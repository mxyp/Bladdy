// Each worklet packet contains 20 ms of mono samples.
export const profiles = {
  quality: { delay: 20, maxMs: 15000, pauseMs: 600 },
  natural: { delay: 6, maxMs: 4500, pauseMs: 350 },
  fast: { delay: 4, maxMs: 2500, pauseMs: 180 }
}

export type Profile = keyof typeof profiles
export interface Segment {
  start: number
  end: number
  overlap: number
  frames: Float32Array<ArrayBuffer>[]
  style?: { seconds: string, characters: number, lines: number }
}

export class Segmenter {
  private profile: typeof profiles[Profile]
  private start = 0
  constructor(profile = profiles.natural) {
    this.profile = profile
  }

  frames: Segment['frames'] = []
  prefix: Segment['frames'] = []
  quiet = 0
  voiced = 0

  push({ data, start }: { data: ArrayBuffer, start: number }): Segment | undefined {
    const samples = new Float32Array(data)
    let energy = 0
    for (const sample of samples) energy += sample * sample
    const active = energy / samples.length > 0.008 ** 2

    if (!active && !this.frames.length) {
      this.prefix = []
      return
    }
    if (!this.frames.length) this.start = start
    this.frames.push(samples)
    if (active) this.voiced++
    this.quiet = active ? 0 : this.quiet + 1
    const length = this.frames.length
    const { maxMs, pauseMs } = this.profile
    if (length * 20 < maxMs && (length < 25 || this.quiet * 20 < pauseMs)) return

    const segment = {
      start: this.start, end: start + 20,
      overlap: this.prefix.length * 20,
      frames: this.prefix.concat(this.frames)
    }
    const send = this.voiced >= 4
    this.prefix = this.quiet === 0 ? this.frames.slice(-25) : []
    this.frames = []
    this.voiced = this.quiet = 0
    if (send) return segment
  }
}

export function wav(samples: Float32Array) {
  const size = samples.length * 2
  const bytes = new Uint8Array(44 + size)
  const view = new DataView(bytes.buffer)
  const text = (offset: number, value: string) => bytes.set(new TextEncoder().encode(value), offset)
  const u32 = (offset: number, value: number) => view.setUint32(offset, value, true)
  const u16 = (offset: number, value: number) => view.setUint16(offset, value, true)
  text(0, 'RIFF')
  u32(4, size + 36)
  text(8, 'WAVEfmt ')
  u32(16, 16)
  u16(20, 1)
  u16(22, 1)
  u32(24, 16000)
  u32(28, 32000)
  u16(32, 2)
  u16(34, 16)
  text(36, 'data')
  u32(40, size)
  samples.forEach((v, i) => view.setInt16(44 + 2*i, Math.max(-32768, Math.min(32767, v * 32768)), true))
  return bytes
}

export async function encode(frames: Segment['frames'], rate: number) {
  const length = frames.length * frames[0].length
  const context = new OfflineAudioContext(1, Math.round(length * 16000 / rate), 16000)
  const input = context.createBuffer(1, length, rate)
  frames.forEach((frame, i) => input.copyToChannel(frame, 0, i * frame.length))
  const node = context.createBufferSource()
  node.buffer = input
  node.connect(context.destination)
  node.start()
  const rendered = await context.startRendering()
  const bytes = wav(rendered.getChannelData(0))
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  }
  return btoa(binary)
}
