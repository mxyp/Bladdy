import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { Captions, splitSubtitle } from '../extension/captions.ts'
import { Segmenter, profiles, wav } from '../extension/speech.ts'

test('late replies do not replace the current cue', async () => {
  const replies = []
  const c = new Captions(4000, () => 0, () => new Promise(resolve => replies.push(resolve)), assert.fail)
  const first = c.submit({ start: 10, end: 1000 })
  const second = c.submit({ start: 1010, end: 2000 })
  replies[1]('two')
  await second
  assert.equal(c.at(1000), '')
  replies[0]('one')
  await first
  assert.equal(c.at(10), 'one')
  assert.equal(c.at(1100), 'two')
  assert.equal(c.at(4600), '')
})

test('context contains only earlier translations and stop cancels delivery', async () => {
  const c = new Captions(4000, () => 0, async (_, context, signal) => {
    if (!context.length) return 'hello'
    assert.deepEqual(context, ['hello'])
    c.close()
    assert.ok(signal.aborted)
    return 'ignored'
  }, assert.fail)
  await c.submit({start:0, end:500})
  await c.submit({start:500, end:1000})
  assert.equal(c.at(600), 'hello')
})

test('skip silence, cut on pauses and overlap continuous speech', () => {
  const s = new Segmenter()
  let start = 0
  function push(count, level) {
    const results = []
    for (let i=0; i<count; i++) {
      const result = s.push({ start, data: new Float32Array(320).fill(level).buffer })
      if (result) results.push(result)
      start += 20
    }
    return results
  }
  assert.deepEqual(push(300,0), [])
  assert.deepEqual(push(30,0.2), [])
  const [a] = push(18,0)
  assert.equal(a.start,6000)
  assert.equal(a.end,6960)
  const [b,c] = push(450,0.2)
  assert.equal(b.end - b.start,4500)
  assert.equal(c.start,b.end)
  assert.equal(c.overlap,500)
  assert.equal(c.frames.length,250)
})

test('encode little-endian 16 kHz mono WAV with clipping', () => {
  const view = new DataView(wav(new Float32Array([-2, 0, 2])).buffer)
  assert.equal(view.getUint32(24,true),16000)
  assert.equal(view.getUint16(22,true),1)
  assert.equal(view.getUint32(40,true),6)
  assert.equal(view.getInt16(44,true),-32768)
  assert.equal(view.getInt16(48,true),32767)
})

test('reading time scales with length, setting and actual arrival', async () => {
  const text = 'a'.repeat(42)
  for (const [speed, duration] of [[14, 3000], [10, 4200], [7, 6000]]) {
    const c = new Captions(6000, () => 8000, async () => text, assert.fail)
    await c.submit({ start:0, end:1000 })
    assert.equal(c.at(1999), '')
    assert.equal(c.at(2000, speed), text)
    assert.equal(c.at(2000 + duration - 1), text)
    assert.equal(c.at(2000 + duration, 7), '')
  }
})

test('fixed pages fit two lines, prefer punctuation and preserve all text', () => {
  const text = 'Oggi parliamo del futuro. Domani inizieremo a lavorare insieme per migliorare la vita di tutti.'
  const pages = splitSubtitle(text)
  assert.ok(pages.length > 1)
  assert.equal(pages[0].text, 'Oggi parliamo del futuro.')
  assert.equal(pages.map(p => p.text).join(' ').replaceAll('\n',' '), text)
  const wide = splitSubtitle('家'.repeat(141), line => line.length)
  for (const page of wide) {
    const lines = page.text.split('\n')
    assert.ok(lines.length <= 2 && lines.every(line => line.length <= 30))
  }
  assert.equal(wide.map(p => p.text).join('').replaceAll('\n',''), '家'.repeat(141))
})

test('advance fixed pages, then replace immediately without reviving old text', async () => {
  const first = 'a'.repeat(84)
  const second = 'b'.repeat(84)
  const c = new Captions(6000, () => 0, async s => s.text, assert.fail)
  await c.submit({start:0, end:4500, text:first + second})
  await c.submit({start:4500, end:5200, text:'Next'})
  assert.equal(c.at(2249).replace('\n',''), first)
  assert.equal(c.at(2250).replace('\n',''), second)
  assert.equal(c.at(4500), 'Next')
  assert.equal(c.at(5999), 'Next')
  assert.equal(c.at(6000), '')
})

test('keep five completed translations and one visible cue', async () => {
  let previous
  const c = new Captions(6000, () => 0, async ({start}, context) => {
    previous = context
    return String(start)
  }, assert.fail)
  for (let i=0; i<7; i++) await c.submit({start:i, end:i+1})
  assert.deepEqual(previous, ['1','2','3','4','5'])
  assert.equal(c.at(6), '6')
})

test('Fast cuts after 2.5 seconds of continuous speech', () => {
  const s = new Segmenter(profiles.fast)
  const data = new Float32Array(320).fill(0.1).buffer
  for (let i=0; i<124; i++) assert.equal(s.push({start:i*20,data}), undefined)
  assert.equal(s.push({start:2480,data}).end,2500)
})

test('wide lines use up to 65 graphemes without changing page boundaries', () => {
  const narrow = line => line.length * 0.4
  const text = 'i'.repeat(84)
  const [page] = splitSubtitle(text, narrow)
  assert.equal(page.text, 'i'.repeat(65) + '\n' + 'i'.repeat(19))
  assert.equal(page.length, 85)
  assert.equal(splitSubtitle('i'.repeat(65), narrow, { characters: 80, lines: 2 })[0].text, 'i'.repeat(65))
})

test('a short ending fits back onto the same page without dropping words', () => {
  const text = 'Dobbiamo trovare una soluzione a questo problema prima della fine della prossima settimana.'
  const pages = splitSubtitle(text)
  assert.equal(pages.length, 1)
  assert.equal(pages[0].text.replaceAll('\n', ' '), text)
  assert.ok(splitSubtitle(text, line => line.length).length > 1)
})

test('pending fragments join in source order even when the second reply arrives first', async () => {
  const replies = []
  const c = new Captions(6000, () => 4000, () => new Promise(resolve => replies.push(resolve)), assert.fail)
  const first = c.submit({ start: 0, end: 3000 })
  const second = c.submit({ start: 3000, end: 4000 })
  replies[1]('a questo problema.')
  await second
  replies[0]('Cerchiamo una soluzione')
  await first
  assert.equal(c.at(-1), '')
  assert.equal(c.at(0), 'Cerchiamo una soluzione a questo problema.')
  assert.equal(c.at(3999), c.at(0))
  assert.equal(c.at(4000), '')
})

test('keep visible text, independent replies, pauses and long continuations separate', async () => {
  for (const [first, second, gap, visible] of [
    ['Ne parliamo', 'più tardi.', 0, true],
    ['Ne parliamo.', 'più tardi.', 0, false],
    ['Ne parliamo', 'Va bene.', 0, false],
    ['Ne parliamo', 'più tardi.', 500, false],
    ['Ne parliamo', 'dopo la pausa pranzo.', 0, false]
  ]) {
    const c = new Captions(6000, () => 4000, async segment => segment.text, assert.fail)
    await c.submit({ start: 0, end: 3000, text: first })
    if (visible) assert.equal(c.at(0), first)
    await c.submit({ start: 3000 + gap, end: 4000, text: second })
    assert.equal(c.at(1000), first)
    assert.equal(c.at(3000 + gap), second)
  }
})
