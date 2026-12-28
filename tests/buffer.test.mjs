import test from 'node:test'
import assert from 'node:assert/strict'
import { FrameBuffer } from '../extension/buffer.js'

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
