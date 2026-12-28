import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'

const context = await chromium.launchPersistentContext('', {
  executablePath: process.env.CHROME_PATH,
  chromiumSandbox: true,
  ignoreDefaultArgs: ['--disable-extensions'],
  args: ['--enable-unsafe-extension-debugging']
})
try {
  const session = await context.browser().newBrowserCDPSession()
  const { id } = await session.send('Extensions.loadUnpacked', { path: resolve('.output/chrome-mv3') })
  const source = context.pages()[0]
  await source.route('https://bladdy.test/', route => route.fulfill({
    contentType: 'text/html',
    body: '<body style="background:red"><button>Play</button></body>'
  }))
  await source.goto('https://bladdy.test/')
  await source.evaluate(() => {
    document.querySelector('button').onclick = () => {
      const audio = new AudioContext()
      const tone = audio.createOscillator()
      tone.connect(audio.destination)
      tone.start()
      setInterval(() => document.title = String(audio.currentTime), 50)
    }
  })
  await source.click('button')
  const { targetInfos } = await session.send('Target.getTargets', { filter: [{ type: 'tab' }] })
  const targetInfo = targetInfos.find(target => target.url === source.url())
  assert.ok(targetInfo, JSON.stringify(targetInfos))
  const [player] = await Promise.all([
    context.waitForEvent('page', { timeout: 5000 }),
    session.send('Extensions.triggerAction', { id, targetId: targetInfo.targetId })
  ])
  player.setDefaultTimeout(6000)
  await player.waitForURL('chrome-extension://' + id + '/player.html?source=*')
  await player.locator('[type=range]').press('Home')
  await player.click('#toggle')
  await player.waitForSelector('canvas:visible').catch(async error => {
    console.error(await player.innerText('body'))
    throw error
  })
  assert.ok(await player.evaluate(() => document.querySelector('canvas')
    .getContext('2d').getImageData(100, 100, 1, 1).data[0] > 220))
  await source.close()
  await player.waitForSelector('#toggle:text("Start")')
  assert.match(await player.innerText('#status'), /stopped sharing/)
  console.log('Tab capture and source shutdown passed')
} finally {
  await context.close()
}
