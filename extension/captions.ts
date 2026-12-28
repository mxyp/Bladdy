import type { Segment } from './speech.ts'

export interface Subtitle { start: number, end: number, text: string }
export type Translate = (segment: Segment, context: string[], signal: AbortSignal) => Promise<string | Subtitle[]>
type Measure = (text: string) => number
type Notify = (message: string, disabled?: boolean) => void
interface Cue extends Subtitle {
  ready: number
  pages: ReturnType<typeof splitSubtitle>
  timeline?: { from?: number, until: number, text: string }[]
}

export const qualityStyles = {
  adaptive: { seconds: '1.5 to 6', characters: 80, lines: 2 },
  longer: { seconds: '3 to 8', characters: 120, lines: 3 },
  extra: { seconds: '4 to 12', characters: 160, lines: 4 }
}

// Plan line breaks once, before playback. Measure in em so zoom and fullscreen
// can scale the same lines without changing the words on screen.
export function splitSubtitle(text: string, width: Measure = s => Array.from(s).length * 0.6, style?: Segment['style']) {
  const clean = text.replace(/\s+/gu, ' ').trim()
  const chars = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    .segment(clean), item => item.segment)
  const lines = []
  const lineLimit = style ? style.characters / style.lines : 42
  let start = 0
  while (start < chars.length) {
    let end = Math.min(start + lineLimit, chars.length)
    while (end > start + 1 && width(chars.slice(start, end).join('')) > 30) end--
    if (end < chars.length) {
      // Prefer sentence and phrase boundaries near the end of the line.
      const min = start + Math.ceil((end - start) * 0.55)
      let best = -Infinity
      let cut = end
      for (let i = end; i > start; i--) {
        const previous = chars[i-1]
        const punctuation = /[.!?。！？؟]/u.test(previous) ? 18 : /[,;:،，、]/u.test(previous) ? 9 : 0
        if (!punctuation && chars[i] !== ' ' && previous !== ' ') continue
        const score = i + (i >= min ? punctuation : 0)
        if (score > best) {
          best = score
          cut = i
        }
      }
      end = cut
    }
    lines.push(chars.slice(start, end).join('').trim())
    start = end
    while (chars[start] === ' ') start++
  }
  const pages = []
  const maxLines = style?.lines ?? 2
  for (let i = 0; i < lines.length;) {
    let page = lines[i++]
    for (let count = 1; count < maxLines && i < lines.length; count++) {
      if (lines.length - i > maxLines - count && /[.!?。！？؟]$/u.test(page)) break
      page += '\n' + lines[i++]
    }
    pages.push({ text: page, length: Array.from(page).length })
  }
  return pages
}

// Keep results in source order. A late reply cannot overwrite a newer cue.
export class Captions {
  readonly controller = new AbortController()
  private width?: Measure
  private delay: number
  private clock: () => number
  private translate: Translate
  private notify: Notify
  cues: Cue[] = []
  pending = 0
  late = 0
  latency: number | null = null
  missed = 0
  resumeAt = 0

  constructor(delay: number, clock: () => number, translate: Translate, notify: Notify, width?: Measure) {
    this.width = width
    this.delay = delay
    this.clock = clock
    this.translate = translate
    this.notify = notify
  }

  async submit(segment: Segment) {
    const { signal } = this.controller
    if (signal.aborted) return
    if (this.clock() < this.resumeAt || this.pending >= 3) {
      this.missed++
      if (this.pending >= 3) this.notify('Translation queue full. Skipping this segment.')
      return
    }
    const context = this.cues.filter(cue => cue.text).slice(-5).map(cue => cue.text)
    const cue: Cue = { ready: Infinity, pages: [], start: segment.start, end: segment.end, text: '' }
    this.cues.push(cue)
    if (this.cues.length > 96) this.cues.shift()
    this.pending++
    const sent = this.clock()
    try {
      const result = await this.translate(segment, context, signal)
      if (signal.aborted) return
      const now = this.clock()
      this.latency = Math.round(now - sent)
      const playback = now - this.delay
      const timed = Array.isArray(result)
      const rows = timed ? result : [{start: cue.start, end: cue.end, text: result.trim()}]
      if (!rows.length || !rows[0].text) return
      if (playback > rows[0].start) this.late++
      const available = rows.filter(row => playback < row.end + (timed ? 0 : 1200))
      if (!available.length || this.cues.some(next =>
        next.start > cue.start && next.ready <= playback && next.text)) {
        this.missed++
        return
      }
      cue.text = rows.map(row => row.text).join(' ')
      cue.ready = Math.max(available[0].start, playback)
      if (timed) {
        cue.timeline = available.flatMap(row => {
          const pages = splitSubtitle(row.text, this.width, segment.style)
          const total = pages.reduce((sum, page) => sum + page.length, 0)
          let used = 0
          return pages.map(page => {
            const from = row.start + (row.end - row.start) * used / total
            used += page.length
            const until = row.start + (row.end - row.start) * used / total
            return { from, until, text: page.text }
          })
        })
      } else {
        cue.pages = splitSubtitle(cue.text, this.width)
      }
    } catch (cause) {
      const error = cause instanceof Error ? cause : new Error(String(cause))
      if (signal.aborted) return
      this.missed++
      if ('permanent' in error && error.permanent) {
        this.close()
        this.notify(error.message + ' Translation disabled until restart.', true)
      } else {
        if ('cooldown' in error && typeof error.cooldown === 'number') this.resumeAt = this.clock() + Math.max(1000, error.cooldown)
        this.notify(error.message + ' Skipping this segment.')
      }
    } finally {
      this.pending--
    }
  }

  at(time: number, charactersPerSecond = 14) {
    const cue = this.cues.findLast(item => item.text && item.ready <= time)
    if (!cue) return ''

    // Lock timing on first display. Changing reading speed must never rewind a page.
    if (!cue.timeline) {
      const weights = cue.pages.map(page => Math.max(20, page.length))
      const total = weights.reduce((sum, n) => sum + n, 0)
      let until = cue.ready
      cue.timeline = cue.pages.map((page, index) => {
        const share = (cue.end - cue.ready) * weights[index] / total
        // Split long translations across the spoken interval. Allow the last
        // page extra reading time until the next segment takes over.
        const reading = page.length * 1000 / charactersPerSecond
        const duration = index === cue.pages.length - 1 ? Math.max(share, reading) : share
        until += Math.max(1500, Math.min(6000, duration))
        return { until, text: page.text }
      })
    }
    return cue.timeline.find(page => (page.from ?? cue.ready) <= time && time < page.until)?.text ?? ''
  }

  close() {
    this.controller.abort()
  }
}
