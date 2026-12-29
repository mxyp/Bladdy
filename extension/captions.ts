import type { Segment } from './speech.ts'

export interface Subtitle { start: number, end: number, text: string }
export type Translate = (segment: Segment, context: string[], signal: AbortSignal) => Promise<string | Subtitle[]>
type Measure = (text: string) => number
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const graphemes = (text: string) => Array.from(segmenter.segment(text), item => item.segment)
const defaultWidth: Measure = text => Array.from(text).length * 0.6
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
export function splitSubtitle(text: string, width: Measure = defaultWidth, style?: Segment['style']) {
  const clean = text.replace(/\s+/gu, ' ').trim()
  const chars = graphemes(clean)
  // Keep timing weights stable unless a short ending fits the preceding page.
  const timingLines = wrap(chars, width, style ? style.characters / style.lines : 42)
  const pages = []
  const maxLines = style?.lines ?? 2
  for (let i = 0; i < timingLines.length;) {
    const first = i++
    while (i - first < maxLines && i < timingLines.length) {
      if (timingLines.length - first > maxLines && /[.!?。！？؟]$/u.test(timingLines[i - 1].text)) break
      i++
    }
    const tail = timingLines[i]
    if (tail && (i === timingLines.length - 1 || /[.!?。！？؟]$/u.test(tail.text))) {
      const prefix = chars.slice(timingLines[first].start, timingLines[i - 1].end).join('').trim()
      if (chars[tail.start - 1] === ' ' && joinEnding(prefix, tail.text, width, style)) i++
    }
    const group = timingLines.slice(first, i)
    const length = Array.from(group.map(line => line.text).join('\n')).length
    const original = chars.slice(group[0].start, group[group.length - 1].end)
    const lines = group.length === 1 ? group : wrap(original, width, 65)
    const display = lines.length <= maxLines ? lines : group
    pages.push({ text: display.map(line => line.text).join('\n'), length })
  }
  return pages
}

function wrap(chars: string[], width: Measure, lineLimit: number) {
  const lines = []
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
    lines.push({ start, end, text: chars.slice(start, end).join('').trim() })
    start = end
    while (chars[start] === ' ') start++
  }
  return lines
}

// A lowercase continuation after an open phrase is safer to join than a
// standalone answer. Check the actual rendered width as well as word count.
function joinEnding(previous: string, ending: string, width: Measure, style?: Segment['style']) {
  if (!/^\p{Ll}/u.test(ending) || ending.split(/\s+/u).length > 3 ||
      /[.!?。！？؟]\s/u.test(ending) || !/\s/u.test(previous) ||
      !/[\p{L}\p{N},]$/u.test(previous)) return
  const text = previous + ' ' + ending
  const chars = graphemes(text)
  if (style && chars.length > style.characters) return
  const lines = wrap(chars, width, 65)
  if (lines.length <= (style?.lines ?? 2)) return lines.map(line => line.text).join('\n')
}

function adjacent(end: number, start: number) {
  return start >= end - 1 && start - end <= 200
}

// Keep results in source order. A late reply cannot overwrite a newer cue.
export class Captions {
  readonly controller = new AbortController()
  private width: Measure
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
    this.width = width ?? defaultWidth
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
        const grouped: Subtitle[] = []
        for (const row of available) {
          const last = grouped.at(-1)
          const joined = last && adjacent(last.end, row.start) &&
            joinEnding(last.text, row.text, this.width, segment.style)
          if (joined) {
            last.text = joined
            last.end = row.end
          } else {
            grouped.push({ ...row })
          }
        }
        cue.timeline = grouped.flatMap(row => {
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
        // Replies can finish in either order. Never wait for another request.
        const index = this.cues.indexOf(cue)
        this.joinPending(this.cues[index - 1], cue, playback)
        this.joinPending(cue, this.cues[index + 1], playback)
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

  private joinPending(previous: Cue | undefined, next: Cue | undefined, playback: number) {
    if (!previous?.text || !next?.text || previous.timeline || next.timeline ||
        playback >= previous.ready || !adjacent(previous.end, next.start) ||
        next.end - previous.start > 6000) return
    const joined = joinEnding(previous.text, next.text, this.width)
    if (!joined) return
    previous.text += ' ' + next.text
    previous.end = next.end
    previous.pages = [{ text: joined, length: Array.from(previous.text).length }]
    next.text = ''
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
