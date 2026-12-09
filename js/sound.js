/**
 * 零依赖 Web Audio API 音效合成器
 */

class SoundManager {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  _ensureCtx() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _tone(freq, duration, type = 'sine', volume = 0.12, delay = 0) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  select() {
    this._tone(680, 0.045, 'triangle', 0.08);
  }

  play() {
    this._tone(420, 0.07, 'triangle', 0.12, 0);
    this._tone(580, 0.08, 'triangle', 0.1, 0.04);
  }

  pass() {
    this._tone(260, 0.09, 'sine', 0.08);
  }

  bid() {
    this._tone(520, 0.09, 'sine', 0.1);
  }

  bomb() {
    this._tone(130, 0.28, 'sawtooth', 0.18, 0);
    this._tone(90, 0.35, 'square', 0.15, 0.08);
    this._tone(55, 0.4, 'sawtooth', 0.18, 0.16);
  }

  win() {
    [523, 659, 784, 1046].forEach((f, idx) => {
      this._tone(f, 0.18, 'triangle', 0.12, idx * 0.09);
    });
  }

  lose() {
    [392, 349, 311, 261].forEach((f, idx) => {
      this._tone(f, 0.2, 'sine', 0.1, idx * 0.11);
    });
  }
}

export const sound = new SoundManager();
