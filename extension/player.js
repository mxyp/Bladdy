import { translator } from './openrouter.js'
import { Captions, qualityStyles } from './captions.js'
import { Segmenter, profiles } from './speech.js'
import { FrameBuffer } from './buffer.js'

const find = selector => document.querySelector(selector)
const canvas = find('canvas')
const ctx = canvas.getContext('2d', { alpha: false })
const status = find('#status')
const stats = find('#stats')
const notice = find('#notice')
const toggle = find('#toggle')
const full = find('#full')
const slider = find('[type=range]')
const translate = find('#translate')
const settings = find('fieldset')
const key = find('#key')
const source = find('#source')
const target = find('#target')
const stable = find('#stable')
const measure = document.createElement('canvas').getContext('2d')
measure.font = '600 100px system-ui'
const widthInEm = text => measure.measureText(text).width / 100
const memory = find('#memory')
const profile = find('#profile')
const speed = find('#speed')
const qualityDuration = find('#qualityDuration')
function updateDuration() {
  find('#reading').hidden = !translate.checked
  speed.hidden = profile.value === 'quality'
  qualityDuration.hidden = !speed.hidden
}
const model = find('#model')
const custom = find('#custom')
const modelId = () => model.value || custom.value.trim()
model.onchange = () => { custom.hidden = !!model.value }
profile.onchange = () => {
  updateDuration()
  slider.value = profiles[profile.value].delay
  if (profile.value === 'quality' && Number(memory.value) < 2048) memory.value = '2048'
  slider.oninput()
}
const codes = 'af sq ar az eu be bn bs bg ca zh hr cs da nl en et fi fr gl de el gu he hi hu is id it ja kn kk ko lv lt mk ms ml mr no fa pl pt pa ro ru sr sk sl es su sw sv tl ta te th tr uk ur uz vi cy'.split(' ')
const names = new Intl.DisplayNames(['en'], { type: 'language' })
for (const code of codes.sort((a,b) => names.of(a).localeCompare(names.of(b)))) {
  source.add(new Option(names.of(code), code))
  target.add(new Option(names.of(code), code))
}
const locale = navigator.language.split('-')[0]
target.value = codes.includes(locale) ? locale : 'en'
translate.onchange = () => {
  settings.hidden = !translate.checked
  updateDuration()
  if (settings.hidden) key.value = ''
}
slider.oninput = () => { find('output').value = slider.valueAsNumber.toFixed(2) + ' s' }
full.onclick = () => find('main').requestFullscreen()

// Only persist these controls. Translation stays opt-in on each new window.
const preferences = {
  source, target, model, custom, preset: find('#preset'), profile, speed, qualityDuration, memory, delay: slider
}
try {
  const saved = JSON.parse(localStorage.getItem('bladdy.preferences') || '{}')
  for (const [name, control] of Object.entries(preferences)) {
    const value = saved[name]
    if (typeof value !== 'string') continue
    if (control.options && !Array.from(control.options).some(option => option.value === value)) continue
    control.value = value
  }
  model.onchange()
  slider.oninput()
} catch {
  status.textContent = 'Could not load preferences. Using defaults.'
}

function savePreferences() {
  const values = Object.entries(preferences).map(([name, control]) => [name, control.value])
  try {
    localStorage.setItem('bladdy.preferences', JSON.stringify(Object.fromEntries(values)))
  } catch {
    stats.textContent = 'Preferences unavailable in this window.'
  }
}
for (const control of Object.values(preferences)) control.addEventListener('change', savePreferences)

let current
function stop(session, message = 'Preview stopped.') {
  if (!session || current !== session) return
  current = null
  clearTimeout(session.noticeTimer)
  notice.textContent = ''
  session.captions?.close()
  session.pcm?.port.close()
  session.pcm?.disconnect()
  memory.disabled = false
  settings.disabled = translate.disabled = false
  stable.textContent = ''
  cancelAnimationFrame(session.animation)
  session.reader?.cancel().catch(() => {})
  session.stream?.getTracks().forEach(track => track.stop())
  session.audio.close()
  canvas.hidden = true
  canvas.width = 0
  status.textContent = message
  stats.textContent = 'Local preview · No uploads'
  slider.disabled = false
  toggle.textContent = 'Start'
  full.disabled = true
  if (document.fullscreenElement) document.exitFullscreen()
}

async function capture() {
  const { id, error } = await chrome.runtime.sendMessage('capture')
  if (error || !id) throw new Error(error || 'No stream ID. Reopen Bladdy from the source tab.')
  const mandatory = { chromeMediaSource: 'tab', chromeMediaSourceId: id }
  return navigator.mediaDevices.getUserMedia({ audio: { mandatory }, video: { mandatory } })
}

async function start(session) {
  const { audio } = session
  const seconds = slider.valueAsNumber
  const buffer = new FrameBuffer(seconds * 1000, Number(memory.value) * 1024 ** 2)
  const clock = () => audio.currentTime * 1000
  const fail = error => stop(session, error.message)
  try {
    await audio.resume()
    if (current !== session) return
    if (translate.checked) {
      await audio.audioWorklet.addModule('pcm.js')
      if (current !== session) return
      const translateSegment = translator({
        key: key.value.trim(), source: source.value && names.of(source.value),
        target: names.of(target.value), model: modelId(),
        preset: find('#preset').value, rate: audio.sampleRate
      })
      const notify = (message, disabled = false) => {
        if (current !== session) return
        clearTimeout(session.noticeTimer)
        notice.textContent = message
        if (!disabled) session.noticeTimer = setTimeout(() => { notice.textContent = '' }, 5000)
      }
      session.captions = new Captions(buffer.delay, clock, translateSegment, notify, widthInEm)
    }
    const stream = await capture()
    if (current !== session) return stream.getTracks().forEach(track => track.stop())
    session.stream = stream
    for (const track of stream.getTracks()) {
      track.onended = () => stop(session, 'The source tab stopped sharing.')
    }
    const delay = audio.createDelay(Number(slider.max))
    delay.delayTime.value = seconds
    const input = audio.createMediaStreamSource(stream)
    input.connect(delay).connect(audio.destination)
    if (session.captions) {
      const pcm = new AudioWorkletNode(audio, 'pcm', {
        channelCount: 1, channelCountMode: 'explicit', numberOfOutputs: 0
      })
      session.pcm = pcm
      const speech = new Segmenter(profiles[profile.value])
      pcm.port.onmessage = event => {
        if (current !== session || session.captions.controller.signal.aborted) return
        const segment = speech.push(event.data)
        if (!segment) return
        // Keep the prompt and layout in sync even if preferences change in flight.
        if (profile.value === 'quality') segment.style = qualityStyles[qualityDuration.value]
        session.captions.submit(segment)
      }
      pcm.onprocessorerror = () => {
        session.captions.close()
        notice.textContent = 'Audio conversion failed. Restart to resume translation.'
      }
      input.connect(pcm)
    }
    session.reader = new MediaStreamTrackProcessor({ track: stream.getVideoTracks()[0] }).readable.getReader()
    status.textContent = 'Buffering…'
    let count = 0
    let previous = clock()
    const started = previous
    const captureRate = stream.getVideoTracks()[0].getSettings().frameRate || 30
    function paint() {
      if (current !== session) return
      try {
        const now = clock()
        const item = buffer.take(now)
        if (item) {
          const frame = new VideoFrame(item.data, item.init)
          try {
            if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
              canvas.width = frame.displayWidth
              canvas.height = frame.displayHeight
            }
            ctx.drawImage(frame, 0, 0)
          } finally {
            frame.close()
          }
          canvas.hidden = false
          status.textContent = ''
          full.disabled = false
          count++
        }
        if (canvas.hidden && buffer.queue.length) {
          const first = buffer.queue[0]
          const elapsed = now - started
          const fps = elapsed < 1000 ? captureRate : buffer.queue.length * 1000 / elapsed
          const estimate = first.data.length * Math.ceil(fps * seconds)
          const remaining = Math.ceil((first.due - now) / 1000)
          const warning = estimate > buffer.limit ? ' · May exceed RAM limit' : ''
          const label = 'Buffering ' + remaining + ' s · ' + first.init.format +
            ' · Estimated frame storage ' + (estimate / 1024 ** 3).toFixed(2) + ' GiB' + warning
          if (status.textContent !== label) status.textContent = label
        }
        if (session.captions) {
          const text = session.captions.at(now - buffer.delay, Number(speed.value))
          if (stable.textContent !== text) stable.textContent = text
        }
        if (now - previous >= 1000) {
          const fps = Math.round(count * 1000 / (now - previous))
          stats.textContent = [fps + ' fps', Math.ceil(buffer.bytes / 1024 ** 2) + ' MiB',
            buffer.queue.length + ' queued', buffer.skipped + ' skipped'].join(' · ')
          if (session.captions) {
            const { latency, pending, late, missed } = session.captions
            stats.textContent += ' · OpenRouter ' + (latency ?? '–') + ' ms · ' + pending + ' pending · ' + late + ' late · ' + missed + ' missed'
          }
          previous = now
          count = 0
        }
        session.animation = requestAnimationFrame(paint)
      } catch (error) { fail(error) }
    }
    paint()
    while (current === session) {
      const { done, value } = await session.reader.read()
      if (done) break
      await buffer.push(value, clock())
    }
    stop(session)
  } catch (error) { fail(error) }
}

toggle.onclick = () => {
  if (current) return stop(current)
  if (translate.checked && !/^[a-zA-Z0-9._~-]+$/.test(key.value.trim())) {
    status.textContent = 'Enter a valid OpenRouter API key.'
    return
  }
  if (translate.checked && !modelId()) {
    status.textContent = 'Choose an audio model.'
    return
  }
  savePreferences()
  memory.disabled = settings.disabled = translate.disabled = true
  if (translate.checked) stats.textContent = 'OpenRouter · Waiting for speech'
  current = { audio: new AudioContext() }
  slider.disabled = true
  toggle.textContent = 'Stop'
  status.textContent = 'Connecting…'
  start(current)
}
window.onpagehide = () => stop(current)
