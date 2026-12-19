// Sound effects synthesized with Web Audio (no audio files) and short haptic
// pulses. The AudioContext is created/resumed by unlockAudio() on the first tap
// (browsers only allow audio after a user gesture). play() is a silent no-op
// when audio is unavailable, still locked, or turned off in Settings.

import { load, KEYS } from './storage.js';

let ctx = null;

// Create or resume the AudioContext. Call from a user gesture. Resolves once
// the resume attempt settles (or immediately if audio is unavailable). Any
// non-running state is resumed: 'suspended', and iOS's 'interrupted' (after
// backgrounding or a phone call).
export function unlockAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return Promise.resolve();
    if (!ctx) ctx = new AC();
    if (ctx.state !== 'running') return ctx.resume().catch(() => {});
  } catch {
    ctx = null;
  }
  return Promise.resolve();
}

export const audioRunning = () => ctx?.state === 'running';

export const soundOn = () => load(KEYS.settings, null)?.sound !== false;

// One enveloped oscillator note: quick attack, exponential decay.
function tone(freq, at, dur, { type = 'sine', gain = 0.16, to } = {}) {
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(amp).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

// Note frequencies (Hz).
const C5 = 523.25, E5 = 659.25, G5 = 783.99, A5 = 880, B5 = 987.77;
const C6 = 1046.5, E6 = 1318.51, G6 = 1567.98, C7 = 2093;

const SOUNDS = {
  correct: () => { tone(A5, 0, 0.16, { gain: 0.12 }); tone(E6, 0.07, 0.28, { gain: 0.12 }); },
  wrong: () => { tone(190, 0, 0.22, { type: 'triangle', gain: 0.2, to: 110 }); },
  critical: () => [G5, C6, E6, G6, C7].forEach((f, i) => tone(f, i * 0.045, 0.18, { type: 'triangle', gain: 0.09 })),
  levelup: () => {
    [C5, E5, G5].forEach((f, i) => tone(f, i * 0.11, 0.18, { type: 'triangle', gain: 0.13 }));
    [C6, G5, E5].forEach((f) => tone(f, 0.33, 0.7, { type: 'triangle', gain: 0.08 }));
  },
  goal: () => [C5, E5, G5, C6].forEach((f, i) => tone(f, i * 0.03, 0.9, { gain: 0.08 })),
  round: () => { [G5, B5].forEach((f) => tone(f, 0, 0.2, { gain: 0.08 })); [C6, E6, G6].forEach((f) => tone(f, 0.12, 0.7, { gain: 0.07 })); },
  achievement: () => { tone(1760, 0, 0.9, { gain: 0.1 }); tone(2640, 0, 0.5, { gain: 0.035 }); },
  chest: () => {
    tone(300, 0, 0.3, { type: 'triangle', gain: 0.1, to: 900 });
    [E6, G6, C7].forEach((f, i) => tone(f, 0.28 + i * 0.06, 0.25, { gain: 0.07 }));
  },
};

// name: 'correct' | 'wrong' | 'critical' | 'levelup' | 'goal' | 'round' | 'achievement' | 'chest'
// play() is always reached from a tap, so a stalled context gets another
// resume attempt here (this sound is skipped; the next one plays).
export function play(name) {
  if (!ctx || !soundOn()) return;
  if (ctx.state !== 'running') { ctx.resume().catch(() => {}); return; }
  try {
    SOUNDS[name]?.();
  } catch {
    /* audio failures are never worth surfacing */
  }
}

const PULSES = { light: 8, success: [10, 40, 14], error: [24, 50, 24], heavy: 30 };

// Short vibration where supported (Android); a no-op on iOS and desktop.
export function haptic(kind = 'light') {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(PULSES[kind] ?? PULSES.light);
  } catch {
    /* ignore */
  }
}
