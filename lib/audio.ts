// Audio Feedback: âm thanh chime nhẹ nhàng, trong trẻo bằng Web Audio API (0ms latency, không phụ thuộc file ngoài)

interface ChimeNote {
  freq: number;
  delay: number;
  dur: number;
  gain?: number;
  harmonic?: number;
  wave?: OscillatorType;
}

class SoundFX {
  private ctx: AudioContext | null = null;

  private isSoundEnabled() {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem("vlu_sound") !== "off";
    } catch {
      return true;
    }
  }

  private getContext() {
    if (!this.isSoundEnabled()) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playChime(notes: ChimeNote[]) {
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      for (const { freq, delay, dur, gain = 0.18, harmonic = 0.22, wave = "sine" } of notes) {
        const start = now + delay;
        const end = start + dur;

        // Âm cơ bản (tấn công mượt 12ms để không bị tiếng "tách" gắt tai)
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = wave;
        osc.frequency.setValueAtTime(freq, start);

        env.gain.setValueAtTime(0.0001, start);
        env.gain.linearRampToValueAtTime(gain, start + 0.012);
        env.gain.exponentialRampToValueAtTime(0.0008, end);

        osc.connect(env);
        env.connect(ctx.destination);
        osc.start(start);
        osc.stop(end + 0.02);

        // Hòa âm quãng 8 nhẹ giúp tiếng chuông trong và dễ nghe từ xa
        if (harmonic > 0 && wave === "sine") {
          const overtone = ctx.createOscillator();
          const overtoneEnv = ctx.createGain();
          overtone.type = "sine";
          overtone.frequency.setValueAtTime(freq * 2, start);

          overtoneEnv.gain.setValueAtTime(0.0001, start);
          overtoneEnv.gain.linearRampToValueAtTime(gain * harmonic, start + 0.01);
          overtoneEnv.gain.exponentialRampToValueAtTime(0.0005, start + dur * 0.65);

          overtone.connect(overtoneEnv);
          overtoneEnv.connect(ctx.destination);
          overtone.start(start);
          overtone.stop(start + dur * 0.68);
        }
      }
    } catch (e) {
      console.warn("Audio tone error", e);
    }
  }

  // 1. Check-in: 2 nốt chime đi lên trong trẻo (E5 -> B5, kiểu Apple Pay / thẻ từ hiện đại)
  playCheckIn() {
    this.playChime([
      { freq: 659.25, delay: 0.0, dur: 0.24, gain: 0.17, harmonic: 0.24 },
      { freq: 987.77, delay: 0.11, dur: 0.44, gain: 0.2, harmonic: 0.2 },
    ]);
  }

  // 2. Check-out: 2 nốt chime đi xuống ấm áp (A5 -> E5, phân biệt rõ với Check-in)
  playCheckOut() {
    this.playChime([
      { freq: 880.0, delay: 0.0, dur: 0.22, gain: 0.17, harmonic: 0.2 },
      { freq: 659.25, delay: 0.12, dur: 0.46, gain: 0.19, harmonic: 0.16 },
    ]);
  }

  // Fallback thành công chung
  playSuccess() {
    this.playCheckIn();
  }

  // 3. Cảnh báo / Lỗi: 2 tiếng gõ trầm lịch sự (E4 -> C4), rõ ràng nhưng không chói gắt
  playWarning() {
    this.playChime([
      { freq: 329.63, delay: 0.0, dur: 0.13, gain: 0.16, harmonic: 0, wave: "triangle" },
      { freq: 261.63, delay: 0.14, dur: 0.24, gain: 0.18, harmonic: 0, wave: "triangle" },
    ]);
  }

  // 4. Phát hiện mã thiết bị Lab (EQ-)
  playEquipmentChime() {
    this.playChime([
      { freq: 587.33, delay: 0.0, dur: 0.16, gain: 0.15, harmonic: 0.18 },
      { freq: 880.0, delay: 0.09, dur: 0.28, gain: 0.17, harmonic: 0.18 },
    ]);
  }
}

export const soundFX = new SoundFX();
