export default defineUnlistedScript(() => {
  // The graph mixes down to mono before this node. Keep playback at its native rate.
  class PCM extends AudioWorkletProcessor {
    size: number
    packet: Float32Array<ArrayBuffer>
    index: number
    start = 0

    constructor() {
      super()
      this.size = Math.round(sampleRate / 50)
      this.packet = new Float32Array(this.size)
      this.index = 0
    }

    process(inputs: Float32Array[][]) {
      const samples = inputs[0][0]
      if (!samples) return true
      for (let i = 0; i < samples.length; i++) {
        if (!this.index) this.start = currentTime + i / sampleRate
        this.packet[this.index++] = samples[i]
        if (this.index === this.packet.length) {
          const data = this.packet.buffer
          this.port.postMessage({ data, start: this.start * 1000 }, [data])
          this.packet = new Float32Array(this.size)
          this.index = 0
        }
      }
      return true
    }
  }
  registerProcessor('pcm', PCM)
})
