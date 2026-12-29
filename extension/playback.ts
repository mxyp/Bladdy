import { translator } from './openrouter.ts'
import { Captions, qualityStyles } from './captions.ts'
import { Segmenter, profiles } from './speech.ts'
import { FrameBuffer } from './buffer.ts'

import { capture } from './capture.ts'
import type { TranslationOptions } from './openrouter.ts'
import type { Profile } from './speech.ts'

interface PlaybackOptions {
  seconds: number
  memoryMiB: number
  translation?: TranslationOptions
  profile: Profile
  qualityDuration: () => keyof typeof qualityStyles
  speed: () => number
}

interface PlayerEvents {
  frame: (frame: VideoFrame) => void
  measure: (text: string) => number
  status: (text: string) => void
  stats: (text: string) => void
  notice: (text: string) => void
  subtitle: (text: string) => void
  stopped: (message: string) => void
}

export function startPlayback(options: PlaybackOptions, events: PlayerEvents) {
  const audio = new AudioContext()
  const { seconds, translation, profile } = options
  const buffer = new FrameBuffer(seconds * 1000, options.memoryMiB * 1024 ** 2)
  const clock = () => audio.currentTime * 1000
  let stopped = false
  let stream: MediaStream | undefined
  let reader: ReadableStreamDefaultReader<VideoFrame> | undefined
  let captions: Captions | undefined
  let pcm: AudioWorkletNode | undefined
  let animation = 0
  let noticeTimer: number | undefined

  function stop(message = 'Preview stopped.') {
    if (stopped) return
    stopped = true
    clearTimeout(noticeTimer)
    buffer.close()
    captions?.close()
    pcm?.port.close()
    pcm?.disconnect()
    cancelAnimationFrame(animation)
    reader?.cancel().catch(() => {})
    stream?.getTracks().forEach(track => track.stop())
    void audio.close()
    events.stopped(message)
  }

  function fail(error: unknown) {
    stop(error instanceof Error ? error.message : String(error))
  }

  function notify(message: string, disabled = false) {
    if (stopped) return
    clearTimeout(noticeTimer)
    events.notice(message)
    if (!disabled) noticeTimer = window.setTimeout(() => events.notice(''), 5000)
  }

  async function run() {
    await audio.resume()
    if (stopped) return
    if (translation) {
      await audio.audioWorklet.addModule('pcm.js')
      if (stopped) return
      const translate = translator({ ...translation, rate: audio.sampleRate })
      captions = new Captions(buffer.delay, clock, translate, notify, events.measure)
    }
    stream = await capture()
    if (stopped) return stream.getTracks().forEach(track => track.stop())
    for (const track of stream.getTracks()) {
      track.onended = () => stop('The source tab stopped sharing.')
    }
    const delay = audio.createDelay(30)
    delay.delayTime.value = seconds
    const input = audio.createMediaStreamSource(stream)
    input.connect(delay).connect(audio.destination)
    if (captions) {
      const scheduler = captions
      pcm = new AudioWorkletNode(audio, 'pcm', {
        channelCount: 1, channelCountMode: 'explicit', numberOfOutputs: 0
      })
      const speech = new Segmenter(profiles[profile])
      pcm.port.onmessage = event => {
        if (stopped || scheduler.controller.signal.aborted) return
        const segment = speech.push(event.data)
        if (!segment) return
        // Keep the prompt and layout in sync even if preferences change in flight.
        if (profile === 'quality') segment.style = qualityStyles[options.qualityDuration()]
        scheduler.submit(segment)
      }
      pcm.onprocessorerror = () => {
        scheduler.close()
        notify('Audio conversion failed. Restart to resume captions.', true)
      }
      input.connect(pcm)
    }
    const [video] = stream.getVideoTracks()
    reader = new MediaStreamTrackProcessor({ track: video }).readable.getReader()
    events.status('Buffering…')
    let buffering = true
    let count = 0
    let previous = clock()
    const started = previous
    const captureRate = video.getSettings().frameRate || 30
    function paint() {
      if (stopped) return
      try {
        const now = clock()
        const item = buffer.take(now)
        if (item) {
          const frame = new VideoFrame(item.data, item.init)
          try {
            events.frame(frame)
          } finally {
            frame.close()
          }
          if (buffering) events.status('')
          buffering = false
          count++
        }
        if (buffering && buffer.queue.length) {
          const first = buffer.queue[0]
          const elapsed = now - started
          const fps = elapsed < 1000 ? captureRate : buffer.queue.length * 1000 / elapsed
          const estimate = first.data.length * Math.ceil(fps * seconds)
          const remaining = Math.ceil((first.due - now) / 1000)
          const warning = estimate > buffer.limit ? ' · May exceed RAM limit' : ''
          const label = 'Buffering ' + remaining + ' s · ' + first.init.format +
            ' · Estimated frame storage ' + (estimate / 1024 ** 3).toFixed(2) + ' GiB' + warning
          events.status(label)
        }
        if (captions) events.subtitle(captions.at(now - buffer.delay, options.speed()))
        if (now - previous >= 1000) {
          const fps = Math.round(count * 1000 / (now - previous))
          let stats = [fps + ' fps', Math.ceil(buffer.bytes / 1024 ** 2) + ' MiB',
            buffer.queue.length + ' queued', buffer.skipped + ' skipped'].join(' · ')
          if (captions) {
            const { latency, pending, late, missed } = captions
            stats += ' · OpenRouter ' + (latency ?? '–') + ' ms · ' + pending + ' pending · ' + late + ' late · ' + missed + ' missed'
          }
          events.stats(stats)
          previous = now
          count = 0
        }
        animation = requestAnimationFrame(paint)
      } catch (error) { fail(error) }
    }
    paint()
    while (!stopped) {
      const { done, value } = await reader.read()
      if (done) break
      await buffer.push(value, clock())
    }
    stop()
  }

  run().catch(fail)
  return stop
}
