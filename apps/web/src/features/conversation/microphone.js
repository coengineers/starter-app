// Turns what the microphone hears into the sound ElevenLabs reads: one channel, 16,000 samples a
// second, sent every twentieth of a second. It plays nothing back and keeps nothing.
class Microphone extends AudioWorkletProcessor {
  clock = 0;
  count = 0;
  sum = 0;
  offset = 0;
  frame = new DataView(new ArrayBuffer(1600));
  process(inputs) {
    for (const sample of inputs[0]?.[0] ?? []) {
      this.count++;
      this.sum += sample;
      this.clock += 16000;
      if (this.clock < sampleRate) continue;
      this.clock -= sampleRate;
      const level = Math.round((this.sum / this.count) * 32768);
      this.frame.setInt16(
        this.offset,
        Math.max(-32768, Math.min(32767, level)),
        true,
      );
      this.count = this.sum = 0;
      this.offset += 2;
      if (this.offset < 1600) continue;
      this.port.postMessage(this.frame.buffer);
      this.offset = 0;
    }
    return true;
  }
}
registerProcessor("microphone", Microphone);
