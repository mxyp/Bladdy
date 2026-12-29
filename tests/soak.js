import assert from 'node:assert/strict'

// Fast mode produces one segment every 2.5 seconds of continuous tone.
export function observePlayback() {
  const report = window.report = { frames: 0, replies: [], cues: [], warnings: [] }
  const draw = CanvasRenderingContext2D.prototype.drawImage
  CanvasRenderingContext2D.prototype.drawImage = function (image, ...args) {
    if (image instanceof VideoFrame) report.frames++
    return draw.call(this, image, ...args)
  }
  window.addEventListener('DOMContentLoaded', () => {
    let count = 0
    const sent = new Map()
    window.fetch = async (_, { signal }) => {
      const id = ++count
      sent.set(id, playbackAudio.currentTime)
      if (id === 1) await new Promise(resolve => setTimeout(resolve, 5000))
      if (id === 3) return new Response(null, { status: 429, headers: { 'Retry-After': '4' } })
      if (id === 4) return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
      report.replies.push(id)
      return Response.json({ output: [{ content: [{ type: 'output_text', text: 'Cue ' + id + '.' }] }] })
    }
    const watch = (selector, callback) => {
      const el = document.querySelector(selector)
      new MutationObserver(() => {
        if (el.textContent) callback(el.textContent)
      }).observe(el, { subtree: true, childList: true, characterData: true })
    }
    watch('#notice', text => report.warnings.push(text))
    watch('#stable', text => {
      const id = Number(text.match(/\d+/)[0])
      report.cues.push({ id, ms: Math.round((playbackAudio.currentTime - sent.get(id)) * 1000) })
    })
  })
}

export async function checkPlayback(page, seconds) {
  assert.ok(Number.isInteger(seconds) && seconds >= 40, 'Use at least 40 seconds to cover timeout recovery')
  const session = await page.context().newCDPSession(page)
  const memory = async () => {
    const { usedSize, backingStorageSize } = await session.send('Runtime.getHeapUsage')
    return { heapMiB: Math.round(usedSize / 2 ** 20), backingMiB: Math.round(backingStorageSize / 2 ** 20) }
  }
  await page.waitForSelector('canvas:visible')
  let frames = 0
  for (let elapsed = 0; elapsed < seconds;) {
    const step = Math.min(5, seconds - elapsed)
    await page.waitForTimeout(step * 1000)
    elapsed += step
    const sample = await page.evaluate(() => ({
      frames: report.frames, audio: hasAudio(), stats: document.querySelector('#stats').textContent
    }))
    assert.ok(sample.audio && sample.frames > frames, JSON.stringify(sample))
    frames = sample.frames
    if (elapsed === 5 || elapsed % 30 === 0 || elapsed === seconds) {
      console.log(elapsed, sample, await memory())
    }
  }
  const { replies, cues, warnings } = await page.evaluate(() => report)
  const times = cues.map(cue => cue.ms).sort((a, b) => a - b)
  const medianMs = times[Math.floor(times.length / 2)]
  console.log({ warnings, cues: cues.length, medianMs, maxMs: times.at(-1) })
  assert.deepEqual(replies.slice(0, 2), [2, 1])
  assert.match(warnings.join(' '), /429/)
  assert.match(warnings.join(' '), /timed out/)
  // The Fast profile displays a 2.5 s segment at a 4 s delay.
  assert.ok(Math.abs(medianMs - 1500) < 250)
  assert.equal(cues[0].id, 2)
  assert.ok(cues.every(({id}, i) => !i || id > cues[i - 1].id))
  assert.ok(cues.at(-1).id >= Math.floor(seconds / 2.5) - 2)
  await page.click('#toggle')
  await page.waitForFunction(() => playbackAudio.state === 'closed')
  assert.ok(await page.evaluate(() => source.getTracks().every(t => t.readyState === 'ended')))
  await page.evaluate(() => releaseSource())
  await session.send('HeapProfiler.collectGarbage')
  const stopped = await memory()
  console.log('After stop and GC', stopped)
  assert.ok(stopped.backingMiB < 16, 'Frame storage retained after stop')
}
