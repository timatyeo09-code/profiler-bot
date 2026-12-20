// Mono sink. No output connection and no persistence. Return 100 ms of
// 16 kHz PCM at a time. Time is measured in the audio clock, not UI ticks.
class CaptionPCM extends AudioWorkletProcessor {
  constructor() {
    super();
    this.pcm = new Float32Array(1600);
    this.index = this.sum = this.pending = 0;
    this.step = sampleRate / 16000;
    this.left = this.step;
    this.port.onmessage = () => { this.pending = Math.max(0, this.pending - 1); };
  }
  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) {
      this.index = this.sum = 0;
      this.pcm.fill(0);
      this.left = this.step;
      return true;
    }
    for (let i = 0; i < input.length; i++) {
      // Average over fractional source sample intervals, including 44.1 kHz.
      let width = 1;
      while (width > 1e-8) {
        const take = Math.min(this.left, width);
        this.sum += take * (input[i] || 0);
        this.left -= take;
        width -= take;
        if (this.left > 1e-8) continue;
        this.pcm[this.index++] = this.sum / this.step;
        this.sum = 0;
        this.left = this.step;
        if (this.index !== this.pcm.length) continue;
        // Main thread blocked? Drop instead of growing the message queue.
        if (this.pending < 4) {
          const end = (currentFrame + i + 1 - width) / sampleRate;
          this.port.postMessage({end, pcm:this.pcm}, [this.pcm.buffer]);
          this.pending++;
          this.pcm = new Float32Array(1600);
        } else this.pcm.fill(0);
        this.index = 0;
      }
    }
    return true;
  }
}
registerProcessor('bil-caption-pcm', CaptionPCM);
