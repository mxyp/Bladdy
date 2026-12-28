import { FrameBuffer } from './buffer.js'

const find = selector => document.querySelector(selector)
const canvas = find('canvas')
const ctx = canvas.getContext('2d', { alpha: false })
const status = find('#status')
const stats = find('#stats')
const toggle = find('#toggle')
const full = find('#full')
const slider = find('input')
slider.oninput = () => { find('output').value = slider.valueAsNumber.toFixed(2) + ' s' }
full.onclick = () => find('main').requestFullscreen()

let current
function stop(session, message = 'Preview stopped.') {
  if (!session || current !== session) return
  current = null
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
  const buffer = new FrameBuffer(seconds * 1000)
  const clock = () => audio.currentTime * 1000
  const fail = error => stop(session, error.message)
  try {
    await audio.resume()
    if (current !== session) return
    const stream = await capture()
    if (current !== session) return stream.getTracks().forEach(track => track.stop())
    session.stream = stream
    for (const track of stream.getTracks()) {
      track.onended = () => stop(session, 'The source tab stopped sharing.')
    }
    const delay = audio.createDelay(6)
    delay.delayTime.value = seconds
    audio.createMediaStreamSource(stream).connect(delay).connect(audio.destination)
    session.reader = new MediaStreamTrackProcessor({ track: stream.getVideoTracks()[0] }).readable.getReader()
    status.textContent = 'Buffering…'
    let count = 0
    let previous = clock()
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
        if (now - previous >= 1000) {
          const fps = Math.round(count * 1000 / (now - previous))
          stats.textContent = [fps + ' fps', Math.ceil(buffer.bytes / 1024 ** 2) + ' MiB',
            buffer.queue.length + ' queued', buffer.skipped + ' skipped'].join(' · ')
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
  current = { audio: new AudioContext() }
  slider.disabled = true
  toggle.textContent = 'Stop'
  status.textContent = 'Connecting…'
  start(current)
}
window.onpagehide = () => stop(current)
