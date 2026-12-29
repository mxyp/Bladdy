import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { FrameBuffer } from '../extension/buffer.ts'

function frame(timestamp) {
  return { timestamp, visibleRect: { width: 2, height: 2 }, format: 'RGBA',
    allocationSize: () => 16, copyTo: data => { data[0] = timestamp },
    close() { this.closed = true } }
}

test('delay, stale frames and reuse', async () => {
  const buffer = new FrameBuffer(500, 32)
  await buffer.push(frame(1), 0)
  await buffer.push(frame(2), 50)
  assert.equal(buffer.take(499), undefined)
  assert.equal(buffer.take(550).data[0], 2)
  assert.equal(buffer.skipped, 1)
  await buffer.push(frame(3), 600)
  assert.equal(buffer.take(1100).data[0], 3)
  assert.equal(buffer.bytes, 32)
})

test('release capture frames even when full', async () => {
  const buffer = new FrameBuffer(500, 16)
  const a = frame(1), b = frame(2)
  await buffer.push(a, 0)
  await assert.rejects(buffer.push(b, 10), /Buffer full/)
  assert.ok(a.closed && b.closed)
})

test('one simulated hour at 25 fps keeps reusing the same 150 frame buffers', async () => {
  const capacity = 150
  const buffer = new FrameBuffer(6000, capacity * 16)
  const allocations = new Set()
  for (let i = 0; i < 3600 * 25; i++) {
    const now = i * 40
    const item = buffer.take(now)
    if (i >= capacity) {
      assert.equal(item.init.timestamp, i - capacity)
      allocations.add(item.data)
    }
    await buffer.push(frame(i), now)
  }
  assert.equal(allocations.size, capacity)
  assert.equal(buffer.bytes, buffer.limit)
  assert.equal(buffer.queue.length, capacity)
  assert.equal(buffer.skipped, 0)
})

test('stop releases queued and pooled storage even during a frame copy', async () => {
  for (const delay of [4000, 20000]) {
    const buffer = new FrameBuffer(delay)
    for (const i of [1, 2, 3]) await buffer.push(frame(i), i)
    buffer.take(delay + 2)
    const pending = frame(4)
    const copy = buffer.push(pending, 4)
    buffer.close()
    await copy
    assert.ok(pending.closed)
    assert.equal(buffer.bytes, 0)
    assert.equal(buffer.queue.length, 0)
    assert.equal(buffer.take(Infinity), undefined)
  }
})
