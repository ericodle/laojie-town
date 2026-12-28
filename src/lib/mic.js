// Runs on the browser's audio thread: turns the microphone into packets of 16,000 samples a second.
// Everything above what that rate can hold has been filtered out before it gets here.
const RATE = 16000, SIZE = 1280;

registerProcessor('mic', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.packet = new Float32Array(SIZE);
    this.n = 0;
    this.at = 0;
    this.last = 0;
  }

  process(inputs) {
    const sound = inputs[0][0], step = sampleRate / RATE;
    if (!sound) return true;
    for (const s of sound) {
      for (; this.at < 1; this.at += step) {
        this.packet[this.n++] = this.last + (s - this.last) * this.at;
        if (this.n === SIZE) { this.port.postMessage(this.packet); this.n = 0; }
      }
      this.at--;
      this.last = s;
    }
    return true;
  }
});
