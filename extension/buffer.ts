// BT.601 limited range. Average chroma across each 2x2 block of opaque tab pixels.
function toI420(src: Uint8Array, dst: Uint8Array, width: number, height: number, blueFirst: boolean) {
  const size = width * height
  const red = blueFirst ? 2 : 0
  const blue = 2 - red
  let u = size, v = size + size / 4
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      let r = 0, g = 0, b = 0
      for (let row = y; row < y + 2; row++) {
        const pos = row * width + x
        for (let i = pos; i < pos + 2; i++) {
          const offset = i * 4
          const R = src[offset + red], G = src[offset + 1], B = src[offset + blue]
          dst[i] = 16 + ((66 * R + 129 * G + 25 * B + 128) >> 8)
          r += R
          g += G
          b += B
        }
      }
      dst[u++] = 128 + ((-38 * r - 74 * g + 112 * b + 512) >> 10)
      dst[v++] = 128 + ((112 * r - 94 * g - 18 * b + 512) >> 10)
    }
  }
}

// Reuse host memory. Retaining frames from the capture pool can stall capture.
export class FrameBuffer {
  readonly delay: number
  readonly limit: number
  queue: { data: Uint8Array<ArrayBuffer>, due: number, init: VideoFrameBufferInit }[] = []
  private closed = false
  private pool: Uint8Array<ArrayBuffer>[] = []
  private scratch?: Uint8Array<ArrayBuffer>
  bytes = 0
  skipped = 0

  constructor(delay: number, limit = 512 * 1024 ** 2) {
    this.delay = delay
    this.limit = limit
  }

  close() {
    this.closed = true
    this.queue.length = 0
    this.pool.length = 0
    this.scratch = undefined
    this.bytes = 0
  }

  private allocate(size: number) {
    const data = this.pool.pop()
    if (data?.length === size) return data
    if (data) this.bytes -= data.length
    while (this.bytes + size > this.limit && this.pool.length) {
      this.bytes -= this.pool.pop()!.length
    }
    if (this.bytes + size > this.limit) {
      throw new Error('Buffer full. Reduce the delay or the source tab size, then restart.')
    }
    this.bytes += size
    return new Uint8Array(size)
  }

  async push(frame: VideoFrame, now: number) {
    try {
      if (this.closed) return
      const { width, height } = frame.visibleRect!
      const format = frame.format || 'RGBA'
      const options = frame.format ? {} : { format }
      const init: VideoFrameBufferInit = { format, codedWidth: width, codedHeight: height, timestamp: frame.timestamp }
      const size = frame.allocationSize(options)
      let data
      if (this.delay > 8000 && /^(RGB|BGR)[AX]$/.test(format) &&
          !(width % 2 || height % 2) && size === width * height * 4) {
        if (this.scratch?.length !== size) this.scratch = new Uint8Array(size)
        await frame.copyTo(this.scratch, options)
        if (this.closed) return
        data = this.allocate(width * height * 1.5)
        toI420(this.scratch, data, width, height, format.startsWith('B'))
        init.format = 'I420'
        init.colorSpace = { matrix: 'smpte170m', fullRange: false, primaries: 'bt709', transfer: 'bt709' }
      } else {
        data = this.allocate(size)
        init.layout = await frame.copyTo(data, options)
        if (this.closed) return
        if (frame.format) init.colorSpace = frame.colorSpace
      }
      this.queue.push({ data, due: now + this.delay, init })
    } finally {
      frame.close()
    }
  }

  take(now: number) {
    let last
    while (this.queue.length && this.queue[0].due <= now) {
      if (last) {
        this.pool.push(last.data)
        this.skipped++
      }
      last = this.queue.shift()
    }
    if (last) this.pool.push(last.data)
    return last
  }
}
