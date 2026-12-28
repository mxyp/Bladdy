// Reuse host memory. Retaining frames from the capture pool can stall capture.
export class FrameBuffer {
  constructor(delay, limit = 512 * 1024 ** 2) {
    this.delay = delay
    this.limit = limit
    this.queue = []
    this.pool = []
    this.bytes = 0
    this.skipped = 0
  }

  allocate(size) {
    const data = this.pool.pop()
    if (data?.length === size) return data
    if (data) this.bytes -= data.length
    while (this.bytes + size > this.limit && this.pool.length) {
      this.bytes -= this.pool.pop().length
    }
    if (this.bytes + size > this.limit) {
      throw new Error('Buffer full. Reduce the delay or the source tab size, then restart.')
    }
    this.bytes += size
    return new Uint8Array(size)
  }

  async push(frame, now) {
    try {
      const options = frame.format ? {} : { format: 'RGBA' }
      const data = this.allocate(frame.allocationSize(options))
      const layout = await frame.copyTo(data, options)
      const { width, height } = frame.visibleRect
      this.queue.push({ data, due: now + this.delay, init: {
        format: frame.format || 'RGBA', layout, codedWidth: width, codedHeight: height,
        colorSpace: frame.format ? frame.colorSpace : undefined, timestamp: frame.timestamp
      } })
    } finally {
      frame.close()
    }
  }

  take(now) {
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
