import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { Captions } from '../extension/captions.ts'
import { timedSubtitles } from '../extension/openrouter.ts'
import { Segmenter, profiles } from '../extension/speech.ts'
import { FrameBuffer } from '../extension/buffer.ts'

test('Quality waits for 600 ms of silence or 15 seconds of speech', () => {
  const s = new Segmenter(profiles.quality)
  const data = new Float32Array(320).fill(0.1).buffer
  for (let i=0; i<749; i++) assert.equal(s.push({start:i*20,data}), undefined)
  assert.equal(s.push({start:14980,data}).end,15000)
  for (let i=0; i<20; i++) s.push({start:15000+i*20,data})
  const silence = new Float32Array(320).buffer
  for (let i=0; i<29; i++) assert.equal(s.push({start:15400+i*20,data:silence}), undefined)
  assert.equal(s.push({start:15980,data:silence}).end,16000)
})

const segment = { start:15000, end:30000, overlap:500 }
test('sort, trim overlap and preserve pauses between timed subtitles', async () => {
  const rows = timedSubtitles(JSON.stringify([
    {start:4, end:7, text:'second'},
    {start:0, end:0.5, text:'old'},
    {start:0.5, end:2, text:'first'}
  ]), segment)
  const c = new Captions(20000, () => 30000, async () => rows, assert.fail)
  await c.submit(segment)
  assert.equal(c.at(14999),'')
  assert.equal(c.at(15000),'first')
  assert.equal(c.at(16500),'')
  assert.equal(c.at(18500),'second')
  assert.equal(c.at(21500),'')
})

test('handle missing timestamps, empty responses and malformed JSON', () => {
  assert.deepEqual(timedSubtitles('[{"text":"hello"}]', segment), [{start:15000,end:30000,text:'hello'}])
  assert.deepEqual(timedSubtitles('[]', segment), [])
  assert.throws(() => timedSubtitles('[{',segment), /timestamp/)
})

test('long buffers convert opaque RGB and BGR to matching I420 red', async () => {
  for (const format of ['RGBA','BGRX']) {
    const b = new FrameBuffer(20000)
    const pixel = format === 'RGBA' ? [255,0,0,255] : [0,0,255,255]
    await b.push({format, visibleRect:{width:2,height:2}, allocationSize:()=>16,
      copyTo:data=>data.set(Array(4).fill(pixel).flat()), close(){}}, 0)
    assert.equal(b.take(19999),undefined)
    assert.deepEqual([...b.take(20000).data],[82,82,82,82,90,240])
  }
})

test('Quality respects the maximum line count within the supplied timestamps', async () => {
  const { qualityStyles } = await import('../extension/captions.ts')
  for (const style of Object.values(qualityStyles)) {
    const text = 'a'.repeat(style.characters)
    const c = new Captions(20000, () => 15000, async () => [
      { start: 1000, end: 6000, text },
      { start: 7000, end: 9000, text:'Next' }
    ], assert.fail)
    await c.submit({ start:0, end:15000, style })
    assert.equal(c.at(999), '')
    assert.ok(c.at(1000).split('\n').length <= style.lines)
    assert.equal(c.at(5999).replaceAll('\n',''), text)
    assert.equal(c.at(6000), '')
    assert.equal(c.at(7000), 'Next')
  }
})

test('Quality joins nearby endings while keeping the next pause and timestamps', async () => {
  const c = new Captions(20000, () => 15000, async () => [
    { start: 1000, end: 3000, text: 'Siamo arrivati' },
    { start: 3100, end: 4000, text: 'a destinazione.' },
    { start: 5000, end: 6000, text: 'Ci vediamo' },
    { start: 7000, end: 8000, text: 'a casa.' }
  ], assert.fail)
  await c.submit({ start: 0, end: 15000, style: { characters: 80, lines: 2 } })
  assert.equal(c.at(999), '')
  assert.equal(c.at(1000), 'Siamo arrivati a destinazione.')
  assert.equal(c.at(3999), c.at(1000))
  assert.equal(c.at(4000), '')
  assert.equal(c.at(5000), 'Ci vediamo')
  assert.equal(c.at(6500), '')
  assert.equal(c.at(7000), 'a casa.')
})
