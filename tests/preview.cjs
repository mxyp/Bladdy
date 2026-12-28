// Run with playwright-core available and CHROME_PATH set.
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const path = require('node:path')

async function test() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, chromiumSandbox: true })
  try {
    const page = await browser.newPage()
    page.on('pageerror', console.error)
    await page.route('**/*', route => {
      const file = new URL(route.request().url()).pathname.slice(1)
      if (!['player.html','player.css','player.js','buffer.js'].includes(file)) return route.abort()
      return route.fulfill({ path: path.resolve('extension', file) })
    })
    await page.goto('https://bladdy.test/player.html')
    await page.evaluate(() => {
      window.chrome.runtime = { sendMessage: async () => ({ id: 'test' }) }
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement('canvas')
        canvas.width = 1920
        canvas.height = 1080
        const ctx = canvas.getContext('2d')
        window.source = canvas.captureStream(30)
        window.source.addTrack(new AudioContext().createMediaStreamDestination().stream.getAudioTracks()[0])
        setInterval(() => {
          ctx.fillStyle = 'red'
          ctx.fillRect(0,0,1920,1080)
        }, 33)
        return window.source
      }
    })
    await page.click('#toggle')
    await page.waitForTimeout(1000)
    assert.equal(await page.isVisible('canvas'), false)
    await page.waitForTimeout(4500)
    console.log(await page.innerText('body'))
    assert.equal(await page.isVisible('canvas'), true)
    assert.ok(await page.evaluate(() => document.querySelector('canvas').getContext('2d').getImageData(1,1,1,1).data[0] > 220))
    await page.click('#toggle')
    assert.ok(await page.evaluate(() => source.getTracks().every(t => t.readyState === 'ended')))
  } finally { await browser.close() }
}
test()
