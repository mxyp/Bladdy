import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { version } from '../package.json'

const context = await chromium.launchPersistentContext('', {
  executablePath: process.env.CHROME_PATH,
  chromiumSandbox: true,
  ignoreDefaultArgs: ['--disable-extensions'],
  args: ['--enable-unsafe-extension-debugging']
})
let extracted
try {
  if (process.argv.includes('--zip')) {
    extracted = await mkdtemp(resolve(tmpdir(), 'bladdy-release-'))
    const archive = resolve('.output', 'bladdy-' + version + '-chrome.zip')
    await Bun.$`unzip -q ${archive} -d ${extracted}`
    const manifest = await Bun.file(resolve(extracted, 'manifest.json')).json()
    assert.equal(manifest.version, version)
    assert.equal(manifest.manifest_version, 3)
    console.log('Testing extracted archive', archive)
  }
  console.log(process.platform, context.browser().version())
  const session = await context.browser().newBrowserCDPSession()
  const { id } = await session.send('Extensions.loadUnpacked', { path: extracted ?? resolve('.output/chrome-mv3') })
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
  await session.send('Extensions.triggerAction', { id, targetId: targetInfo.targetId })
  // Chrome exposes the toolbar popup as a separate DevTools target.
  let popup
  for (let i = 0; i < 50 && !popup; i++) {
    await source.waitForTimeout(100)
    popup = (await session.send('Target.getTargets')).targetInfos.find(t => t.url.endsWith('/popup.html'))
  }
  assert.ok(popup)
  const { sessionId } = await session.send('Target.attachToTarget', { targetId: popup.targetId })
  const [player] = await Promise.all([
    context.waitForEvent('page', { timeout: 5000 }),
    session.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({
      id: 1, method: 'Runtime.evaluate', params: { expression: `{
        const delay = document.querySelector('input[type=range]')
        delay.value = '0.5'
        delay.dispatchEvent(new Event('input'))
        document.querySelector('#start').click()
      }` }
    }) })
  ])
  player.setDefaultTimeout(9000)
  await player.waitForURL('chrome-extension://' + id + '/player.html?source=*')
  await player.waitForSelector('canvas:visible').catch(async error => {
    console.error(await player.innerText('body'))
    throw error
  })
  assert.ok(await player.evaluate(() => document.querySelector('canvas')
    .getContext('2d').getImageData(100, 100, 1, 1).data[0] > 220))
  assert.ok(!(await session.send("Target.getTargets")).targetInfos.some(t => t.targetId === popup.targetId))
  await player.click('#full')
  await player.waitForFunction(() => document.fullscreenElement?.contains(document.querySelector('canvas')))
  await player.click('#full')
  await player.waitForFunction(() => !document.fullscreenElement)
  // Restart at once in the same window; the capture permission still applies.
  await player.click('#toggle')
  await player.click('#toggle')
  await player.waitForSelector('canvas:visible').catch(async error => {
    console.error(await player.innerText('body'))
    throw error
  })
  // Another site revokes the permission until the icon is clicked again.
  await player.click('#toggle')
  await source.route('https://other.test/', route => route.fulfill({
    contentType: 'text/html', body: '<body style="background:red">'
  }))
  await source.goto('https://other.test/')
  await player.click('#toggle')
  await player.waitForFunction(() => document.querySelector('#status').textContent.startsWith('Click the Bladdy icon'))
    .catch(async error => {
      console.error(await player.innerText('body'))
      throw error
    })
  await source.bringToFront()
  await session.send('Extensions.triggerAction', { id, targetId: targetInfo.targetId })
  await player.waitForTimeout(500)
  await player.click('#toggle')
  await player.waitForSelector('canvas:visible').catch(async error => {
    console.error(await player.innerText('body'))
    throw error
  })
  await source.close()
  await player.waitForSelector("canvas", { state: "hidden" })
  assert.match(await player.innerText('#status'), /stopped sharing/)
  console.log('Tab capture, fullscreen and source shutdown passed')
} finally {
  await context.close()
  if (extracted) await rm(extracted, { recursive: true, force: true })
}
