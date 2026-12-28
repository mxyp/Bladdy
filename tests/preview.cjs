// Run with playwright-core available and CHROME_PATH set.
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const path = require('node:path')

async function test() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, chromiumSandbox: true })
  const server = require('node:http').createServer((req, res) => {
    const file = req.url.slice(1)
    if (!['player.html','player.css','player.js','buffer.js','pcm.js','openrouter.js','speech.js','captions.js'].includes(file)) {
      return res.writeHead(404).end()
    }
    const type = { '.js':'text/javascript', '.html':'text/html', '.css':'text/css' }
    res.setHeader('Content-Type', type[path.extname(file)])
    res.end(require('node:fs').readFileSync(path.resolve('extension', file)))
  })
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const page = await browser.newPage()
    page.on('pageerror', console.error)
    await page.goto('http://127.0.0.1:' + server.address().port + '/player.html')
    await page.evaluate(() => {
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
          const text = JSON.stringify([{start:0,end:2,text:'First'}, {start:2.5,end:5,text:'Second'}])
          return Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]})
        }
        return Response.json({output:[{type:'message',content:[{type:'output_text',text:'Oggi parliamo del futuro. Domani inizieremo a lavorare insieme per migliorare la vita di tutti.'}]}]})
      }
      window.chrome.runtime = { sendMessage: async () => ({ id: 'test' }) }
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement('canvas')
        canvas.width = 1920
        canvas.height = 1080
        const ctx = canvas.getContext('2d')
        window.source = canvas.captureStream(30)
        const audio = new AudioContext()
        await audio.resume()
        const sink = audio.createMediaStreamDestination()
        const tone = audio.createOscillator()
        tone.connect(sink)
        tone.start()
        window.source.addTrack(sink.stream.getAudioTracks()[0])
        setInterval(() => {
          ctx.fillStyle = 'red'
          ctx.fillRect(0,0,1920,1080)
        }, 33)
        return window.source
      }
    })
    if (process.argv.includes('--quality')) {
      await page.check('#translate')
      await page.selectOption('#profile', 'quality')
      assert.ok(await page.isVisible('#qualityDuration'))
      assert.equal(await page.inputValue('#qualityDuration'), 'longer')
      assert.ok(await page.isHidden('#speed'))
      await page.selectOption('#memory', '4096')
      await page.selectOption('#model', 'google/gemini-3.8-flash')
      await page.fill('#key', 'test-key')
      assert.equal(await page.inputValue('[type=range]'), '20')
      await page.click('#toggle')
      await page.waitForTimeout(3000)
      console.log(await page.innerText('#status'))
      assert.match(await page.innerText('#status'), /I420.*Estimated/)
      await page.waitForFunction(() => document.querySelector('#stable').textContent === 'First', null, {timeout: 23000})
      assert.match(await page.evaluate(() => window.mock.instructions), /3 to 8 seconds per subtitle, up to 120 characters/)
      assert.equal(await page.evaluate(() => window.mock.bytes), 44 + 16000 * 2 * 15)
      await page.waitForFunction(() => document.querySelector('#stable').textContent === 'Second', null, {timeout:5000})
      console.log(await page.innerText('#stats'))
      assert.ok(await page.evaluate(() => document.querySelector('canvas').getContext('2d').getImageData(1,1,1,1).data[0] > 220))
      await page.click('#toggle')
      return
    }
    await page.click('#toggle')
    await page.waitForTimeout(1000)
    assert.equal(await page.isVisible('canvas'), false)
    await page.waitForSelector('canvas:visible', { timeout: 8500 })
    await page.waitForTimeout(2200)
    console.log(await page.innerText('body'))
    assert.equal(await page.isVisible('canvas'), true)
    assert.ok(await page.evaluate(() => document.querySelector('canvas').getContext('2d').getImageData(1,1,1,1).data[0] > 220))
    await page.click('#toggle')
    assert.ok(await page.evaluate(() => source.getTracks().every(t => t.readyState === 'ended')))
    assert.equal(await page.evaluate(() => !!window.mock), false)
    await page.check('#translate')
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
    await page.click('#toggle')
    await page.waitForTimeout(600)
    assert.equal(await page.textContent('#stable'), '')
    assert.match(await page.textContent('#status'), /Estimated frame storage/)
    await page.waitForFunction(() => document.querySelector('#stable').textContent === 'Oggi parliamo del futuro.', null, {timeout: 9500}).catch(async error => { console.log(await page.innerText('header'), await page.evaluate(() => window.mock)); throw error })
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
    assert.ok(second.height > first.height && second.height <= first.height * 2)
    assert.ok(Math.abs(first.y + first.height - second.y - second.height) < 1)
    assert.ok(second.x >= 0 && second.x + second.width <= page.viewportSize().width)
    await page.waitForFunction(() => document.querySelector('#stats').textContent.includes('1 missed'), null, {timeout: 6000})
    assert.match(await page.textContent('#notice'), /503/)
    assert.equal(await page.isVisible('canvas'), true)
    await page.waitForFunction(() => window.requests >= 3, null, {timeout: 6500})
    await page.click('#toggle')
    assert.equal(await page.textContent('#stable'), '')
    await page.selectOption('#memory', '4096')
    await page.selectOption('#model', 'google/gemini-3.8-flash')
    await page.selectOption('#speed', '14')
    await page.locator('[type=range]').press('End')
    assert.ok(!await page.evaluate(() => JSON.stringify(localStorage).includes('test-key')))
    await page.reload()
    assert.equal(await page.inputValue('#key'), '')
    assert.equal(await page.isChecked('#translate'), false)
    assert.equal(await page.inputValue('#memory'), '4096')
    assert.equal(await page.inputValue('#model'), 'google/gemini-3.8-flash')
    assert.equal(await page.inputValue('[type=range]'), '30')
    assert.equal(await page.inputValue('#target'), 'it')
    assert.equal(await page.inputValue('#speed'), '14')
    assert.equal(await page.inputValue('#profile'), 'natural')
  } finally { server.close(); await browser.close() }
}
test()
