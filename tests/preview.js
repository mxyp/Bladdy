import { observePlayback, checkPlayback } from './soak.js'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, chromiumSandbox: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch(request) {
    const file = new URL(request.url).pathname.slice(1)
    if (!/^((?:player|popup)\.html|pcm\.js|(?:assets|chunks)\/[\w.-]+\.(?:js|css))$/.test(file)) {
      return new Response(null, { status: 404 })
    }
    return new Response(Bun.file('.output/chrome-mv3/' + file))
  }
})

async function preview(mode) {
  const context = await browser.newContext()
  let page
  let session
  let settings = {}
  async function popup() {
    page = await context.newPage()
    await page.goto(new URL('popup.html', server.url).href)
  }
  async function start() {
    await page.click('#start')
    assert.ok(session)
    const captions = !!session.key
    await page.close()
    page = await context.newPage()
    await page.addInitScript(values => Object.assign(window, values), settings)
    if (mode === 'soak') await page.addInitScript(observePlayback)
    await page.goto(new URL('player.html', server.url).href)
    assert.ok(await page.isHidden('#controls'))
    assert.ok(await page.isHidden('#stats'))
    // Subtitle controls exist only when the session has captions.
    if (!captions) {
      assert.equal(await page.locator('[aria-controls=controls]').count(), 0)
      return
    }
    await page.click('[aria-controls=controls]')
    assert.ok(await page.isVisible('#controls'))
    assert.ok(await page.isHidden('#stats'))
  }
  const errors = []
  context.on('weberror', event => errors.push(event.error().message))
  try {
    await context.exposeFunction('message', message => {
      if (message.type === 'start') {
        session = message.session
        return true
      }
      if (message === 'session') {
        const current = session
        session = undefined
        return current
      }
      return { id: 'test' }
    })
    await context.addInitScript(() => {
      if (location.href === 'about:blank') return
      window.close = () => {}
      // Observe the delayed signal without changing the playback graph.
      const createDelay = AudioContext.prototype.createDelay
      AudioContext.prototype.createDelay = function (max) {
        const delay = createDelay.call(this, max)
        const analyser = this.createAnalyser()
        delay.connect(analyser)
        const samples = new Float32Array(analyser.fftSize)
        window.hasAudio = () => {
          analyser.getFloatTimeDomainData(samples)
          return samples.some(value => Math.abs(value) > 0.1)
        }
        window.playbackAudio = this
        // Track the first arrival of each signal on the same clock. The
        // synthetic camera may deliver its first frame after the tone starts.
        const onset = window.onset = {}
        const observe = () => {
          if (this.state === 'closed') return
          if (window.hasAudio()) onset.audio ??= this.currentTime
          if (!document.querySelector('canvas').hidden) onset.video ??= this.currentTime
          if (document.querySelector('#stable').textContent) onset.subtitle ??= this.currentTime
          if (Object.keys(onset).length < 3) requestAnimationFrame(observe)
        }
        requestAnimationFrame(observe)
        return delay
      }
      window.fetch = async (url, options) => {
        window.requests = (window.requests || 0) + 1
        if (window.requests === 2) return new Response(null, {status:503})
        const body = JSON.parse(options.body)
        const parts = body.input[0].content
        const bytes = atob(parts[1].input_audio.data)
        window.mock = {
          url, model: body.model, instructions: body.instructions,
          bytes: bytes.length, header: bytes.slice(0,4), auth: options.headers.Authorization
        }
        if (body.instructions.includes('JSON array')) {
          const text = JSON.stringify([{start:0,end:1.4,text:'We are'}, {start:1.4,end:2,text:'almost there.'}, {start:2.5,end:5,text:'Second'}])
          return Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]})
        }
        return Response.json({output:[{type:'message',content:[{type:'output_text',text:'Oggi parliamo del futuro. Domani inizieremo a lavorare insieme per migliorare la vita di tutti.'}]}]})
      }
      window.chrome.runtime = { sendMessage: window.message }
      window.chrome.tabs = { query: async () => [{ id: 1 }] }
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement('canvas')
        canvas.width = window.width || 1920
        canvas.height = window.height || 1080
        const ctx = canvas.getContext('2d')
        window.source = canvas.captureStream(window.fps || 30)
        const audio = new AudioContext()
        await audio.resume()
        const sink = audio.createMediaStreamDestination()
        const tone = audio.createOscillator()
        tone.connect(sink)
        tone.start()
        window.source.addTrack(sink.stream.getAudioTracks()[0])
        const timer = setInterval(() => {
          ctx.fillStyle = 'red'
          ctx.fillRect(0, 0, canvas.width, canvas.height)
        }, 1000 / (window.fps || 30))
        window.releaseSource = () => {
          clearInterval(timer)
          tone.stop()
          return audio.close()
        }
        return window.source
      }
    })
    await popup()
    if (mode === 'soak') {
      settings = { width: 640, height: 360, fps: 30 }
      await page.check('#captions')
      await page.selectOption('#profile', 'fast')
      await page.fill('#key', 'test-key')
      await start()
      await checkPlayback(page, Number(process.argv[3] ?? 300))
      return
    }
    if (mode === 'quality') {
      await page.check('#captions')
      await page.selectOption('#mode', 'transcribe')
      await page.selectOption('#profile', 'quality')
      assert.ok(await page.isVisible('#qualityDuration'))
      assert.equal(await page.inputValue('#qualityDuration'), 'longer')
      assert.ok(await page.isHidden('#speed'))
      await page.selectOption('#memory', '4096')
      await page.selectOption('#model', 'google/gemini-3.8-flash')
      await page.fill('#key', 'test-key')
      assert.equal(await page.inputValue('[type=range]'), '20')
      await start()
      await page.waitForTimeout(3000)
      console.log(await page.innerText('#status'))
      assert.match(await page.innerText('#status'), /I420.*Estimated/)
      await page.waitForFunction(() => document.querySelector('#stable').textContent === 'We are almost there.', null, {timeout: 23000})
      assert.match(await page.evaluate(() => window.mock.instructions), /Transcribe the detected language/)
      assert.match(await page.evaluate(() => window.mock.instructions), /3 to 8 seconds per subtitle, up to 120 characters/)
      assert.equal(await page.evaluate(() => window.mock.bytes), 44 + 16000 * 2 * 15)
      await page.waitForFunction(() => document.querySelector('#stable').textContent === 'Second', null, {timeout:5000})
      console.log(await page.innerText('#stats'))
      assert.ok(await page.evaluate(() => document.querySelector('canvas').getContext('2d').getImageData(1,1,1,1).data[0] > 220))
      await page.click('#toggle')
      await page.evaluate(() => window.releaseSource())
      return
    }
    await start()
    await page.waitForTimeout(1000)
    assert.equal(await page.isVisible('canvas'), false)
    assert.equal(await page.evaluate(() => window.hasAudio()), false)
    await page.waitForSelector('canvas:visible', { timeout: 8500 })
    await page.waitForTimeout(2200)
    assert.ok(await page.evaluate(() => window.hasAudio()))
    assert.equal(await page.isVisible('canvas'), true)
    assert.ok(await page.evaluate(() => document.querySelector('canvas').getContext('2d').getImageData(1,1,1,1).data[0] > 220))
    await page.click('#toggle')
    assert.ok(await page.evaluate(() => source.getTracks().every(t => t.readyState === 'ended')))
    await page.evaluate(() => window.releaseSource())
    assert.equal(await page.evaluate(() => !!window.mock), false)
    // Playback restarts in the same window with the same session.
    assert.equal(await page.innerText('#toggle'), 'Start')
    await page.click('#toggle')
    assert.equal(await page.innerText('#toggle'), 'Stop')
    await page.waitForSelector('canvas:visible', { timeout: 8500 })
    await page.waitForFunction(() => window.hasAudio(), null, { timeout: 2000 })
    await page.click('#toggle')
    assert.ok(await page.evaluate(() => source.getTracks().every(t => t.readyState === 'ended')))
    await page.evaluate(() => window.releaseSource())
    await page.close()
    await popup()
    await page.check('#captions')
    assert.equal(await page.inputValue('#profile'), 'natural')
    assert.equal(await page.inputValue('[type=range]'), '6')
    await page.selectOption('#profile', 'fast')
    assert.equal(await page.inputValue('[type=range]'), '4')
    await page.selectOption('#profile', 'natural')
    await page.selectOption('#model', '')
    assert.ok(await page.isVisible('#custom'))
    await page.selectOption('#model', 'qwen/qwen3.8-omni-flash')
    assert.ok(await page.isHidden('#custom'))
    await page.fill('#key', 'test-key')
    await page.selectOption('#target', 'it')
    await start()
    await page.waitForTimeout(600)
    assert.equal(await page.textContent('#stable'), '')
    assert.match(await page.textContent('#status'), /Estimated frame storage/)
    await page.waitForFunction(() => document.querySelector('#stable').textContent === 'Oggi parliamo del futuro.', null, {timeout: 9500}).catch(async error => { console.log(await page.innerText('header'), await page.evaluate(() => window.mock)); throw error })
    await page.waitForFunction(() => Object.keys(window.onset).length === 3, null, { timeout: 1000 })
    const onset = await page.evaluate(() => window.onset)
    console.log('Natural onset (seconds)', onset)
    for (const time of Object.values(onset)) assert.ok(time >= 5.95 && time < 6.5)
    assert.ok(Math.abs(onset.audio - onset.video) < 0.25)
    assert.ok(Math.abs(onset.audio - onset.subtitle) < 0.25)
    const mock = await page.evaluate(() => window.mock)
    assert.equal(mock.url, 'https://openrouter.ai/api/v1/responses')
    assert.match(mock.instructions, /Italian/)
    assert.equal(mock.header, 'RIFF')
    assert.equal(mock.bytes, 44 + 16000 * 2 * 4.5)
    assert.equal(mock.model, 'qwen/qwen3.8-omni-flash')
    assert.equal(mock.auth, 'Bearer test-key')
    const bounds = () => page.locator('#stable').boundingBox()
    const first = await bounds()
    await page.selectOption('#speed', '7')
    assert.equal(await page.inputValue('#speed'), '7')
    await page.waitForFunction(() => document.querySelector('#stable').textContent.startsWith('Domani'), null, {timeout: 5000})
    const second = await bounds()
    assert.ok(await page.locator('#stable').evaluate(el => el.textContent.split('\n')[0].length > 42))
    assert.ok(second.width <= page.viewportSize().width * 0.9 + 1)
    await page.locator('#size').press('End')
    assert.ok((await bounds()).width <= page.viewportSize().width * 0.9 + 1)
    assert.ok(second.height > first.height && second.height <= first.height * 2)
    assert.ok(Math.abs(first.y + first.height - second.y - second.height) < 1)
    assert.ok(second.x >= 0 && second.x + second.width <= page.viewportSize().width)
    await page.waitForFunction(() => document.querySelector('#stats').textContent.includes('1 missed'), null, {timeout: 6000})
    assert.match(await page.textContent('#notice'), /503/)
    assert.equal(await page.isVisible('canvas'), true)
    await page.click('[aria-controls=stats]')
    assert.ok(await page.isVisible('#stats'))
    assert.ok(await page.isVisible('#controls'))
    await page.click('[aria-controls=controls]')
    assert.ok(await page.isVisible('#stats'))
    assert.ok(await page.isHidden('#controls'))
    await page.click('[aria-controls=controls]')
    const size = () => page.locator('#captions').evaluate(el => parseFloat(getComputedStyle(el).fontSize))
    const initialSize = await size()
    await page.locator('#size').press('Home')
    assert.ok(await size() < initialSize)
    await page.locator('#opacity').press('Home')
    await page.locator('#position').press('End')
    await page.fill('#color', '#ff0000')
    assert.equal(await page.locator('#stable').evaluate(el => getComputedStyle(el).color), 'rgb(255, 0, 0)')
    assert.equal(await page.locator('#stable').evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)')
    assert.ok(await page.locator('#captions').evaluate(el => Math.abs(parseFloat(getComputedStyle(el).bottom) - el.parentElement.clientHeight * 0.75) < 1))
    await page.waitForFunction(() => window.requests >= 3, null, {timeout: 6500})
    await page.click('#toggle')
    await page.evaluate(() => window.releaseSource())
    assert.equal(await page.textContent('#stable'), '')
    // Captions resume too, with the key still in memory.
    const sent = await page.evaluate(() => window.requests)
    await page.click('#toggle')
    await page.waitForFunction(count => window.requests > count, sent, { timeout: 8000 })
    assert.equal(await page.evaluate(() => window.mock.auth), 'Bearer test-key')
    await page.waitForFunction(() => document.querySelector('#stable').textContent, null, { timeout: 9500 })
    await page.click('#toggle')
    await page.evaluate(() => window.releaseSource())
    await page.close()
    await popup()
    assert.ok(!await page.evaluate(() => JSON.stringify(localStorage).includes('test-key')))
    assert.equal(await page.isChecked('#remember'), false)
    assert.equal(await page.inputValue('#key'), '')
    await page.check('#captions')
    await page.fill('#key', 'test-key')
    await page.selectOption('#memory', '4096')
    await page.selectOption('#model', 'google/gemini-3.8-flash')
    await page.selectOption('#speed', '14')
    await page.selectOption('#mode', 'transcribe')
    await page.locator('[type=range]').press('End')
    assert.ok(!await page.evaluate(() => JSON.stringify(localStorage).includes('test-key')))
    await page.reload()
    assert.equal(await page.inputValue('#key'), '')
    assert.equal(await page.isChecked('#captions'), false)
    assert.equal(await page.inputValue('#memory'), '4096')
    assert.equal(await page.inputValue('#model'), 'google/gemini-3.8-flash')
    assert.equal(await page.inputValue('[type=range]'), '30')
    assert.equal(await page.inputValue('#mode'), 'transcribe')
    assert.equal(await page.locator('#target').count(), 0)
    await page.check('#captions')
    await page.selectOption('#mode', 'translate')
    assert.equal(await page.inputValue('#target'), 'it')
    assert.equal(await page.inputValue('#speed'), '14')
    assert.equal(await page.inputValue('#profile'), 'natural')
    await page.check('#captions')
    await page.fill('#key', 'temporary-key')
    await page.check('#remember')
    await page.reload()
    await page.check('#captions')
    assert.equal(await page.inputValue('#key'), 'temporary-key')
    await page.uncheck('#remember')
    assert.ok(!await page.evaluate(() => JSON.stringify(localStorage).includes('temporary-key')))
    await page.reload()
    assert.equal(await page.inputValue('#key'), '')
    await page.locator('[type=range]').press('Home')
    for (const [width, height, fps] of [[640, 360, 24], [1280, 720, 60], [640, 480, 30]]) {
      settings = { width, height, fps }
      await start()
      await page.waitForSelector('canvas:visible', { timeout: 5000 })
      assert.deepEqual(await page.locator('canvas').evaluate(c => [c.width, c.height]), [width, height])
      await page.click('#toggle')
      await page.waitForFunction(() => window.playbackAudio.state === 'closed')
      assert.ok(await page.evaluate(() => window.source.getTracks().every(t => t.readyState === 'ended')))
      assert.equal(await page.locator('canvas').evaluate(c => c.width), 0)
      await page.evaluate(() => window.releaseSource())
      await page.close()
      await popup()
    }
  } finally {
    await context.close()
    assert.deepEqual(errors, [])
  }
}

try {
  console.log(process.platform, browser.version())
  if (process.argv[2] === '--soak') {
    await preview('soak')
    console.log('Extended playback passed')
  } else {
    await preview('natural')
    await preview('quality')
    console.log('Preview and Quality passed')
  }
} finally {
  server.stop(true)
  await browser.close()
}
