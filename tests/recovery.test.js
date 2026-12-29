import { afterEach, jest, test } from 'bun:test'
import assert from 'node:assert/strict'
import { Captions } from '../extension/captions.ts'
import { send } from '../extension/openrouter.ts'

afterEach(() => jest.useRealTimers())

test('timeout after 20 seconds skips one cue and restores service', async () => {
  jest.useFakeTimers()
  const warnings = []
  const hang = (_, {signal}) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason))
  })
  const c = new Captions(8000, () => 0, (s, _, signal) =>
    s.start ? 'Recovered' : send({}, 'fake', signal, hang), message => warnings.push(message))
  const first = c.submit({ start:0, end:4000 })
  jest.advanceTimersByTime(19999)
  assert.equal(c.pending, 1)
  jest.advanceTimersByTime(1)
  await first
  assert.match(warnings[0], /timed out after 20 seconds/)
  assert.equal(c.missed, 1)
  await c.submit({ start:4000, end:8000 })
  assert.equal(c.at(4000), 'Recovered')
})

test('full queue skips only the excess segment, expired subtitles stay hidden', async () => {
  let now = 0
  const replies = []
  const c = new Captions(8000, () => now, () => new Promise(resolve => replies.push(resolve)), () => {})
  const jobs = [0,1,2,3].map(i => c.submit({start:i*2000, end:i*2000+2000}))
  assert.equal(c.pending, 3)
  assert.equal(c.missed, 1)
  now = 12000
  replies.forEach(resolve => resolve('test'))
  await Promise.all(jobs)
  assert.equal(c.pending, 0)
  assert.equal(c.missed, 2)
  assert.equal(c.cues[0].text, '')
  assert.equal(c.at(4000), 'test')
})

test('rate limit honors Retry-After, bad credentials disable further calls', async () => {
  let now = 0
  let calls = 0
  const request = async () => new Response(null, {
    status: ++calls === 1 ? 429 : 401, headers: { 'Retry-After':'5' }
  })
  const warnings = []
  const c = new Captions(8000, () => now, (_, context, signal) =>
    send({}, 'fake', signal, request), message => warnings.push(message))
  for (now of [0, 4000, 5000, 9000]) await c.submit({start:now, end:now + 1000})
  assert.equal(calls, 2)
  assert.match(warnings[0], /Rate limit/)
  assert.match(warnings[1], /disabled/)
})

test('stopping cancels in-flight requests and clears their timeout before restart', async () => {
  jest.useFakeTimers()
  const signals = []
  const warnings = []
  const hang = (_, { signal }) => new Promise((resolve, reject) => {
    signals.push(signal)
    signal.addEventListener('abort', () => reject(signal.reason))
  })
  const captions = new Captions(4000, () => 0, (_, context, signal) =>
    send({}, 'fake', signal, hang), message => warnings.push(message))
  const jobs = [0, 2500].map(start => captions.submit({ start, end: start + 2500 }))
  assert.equal(signals.length, 2)
  captions.close()
  await Promise.all(jobs)
  assert.ok(signals.every(signal => signal.aborted))
  assert.equal(captions.pending, 0)
  assert.equal(jest.getTimerCount(), 0)
  assert.deepEqual(warnings, [])
})
