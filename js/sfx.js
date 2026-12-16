// Efectos de sonido de 8 bits sintetizados en el momento (sin archivos de audio).

let ctx = null;
let muted = localStorage.getItem('recreo:mute') === '1';

function ac() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur = 0.08, { type = 'square', vol = 0.06, at = 0, slide = 0 } = {}) {
  if (muted) return;
  const a = ac();
  const t = a.currentTime + at;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export const sfx = {
  get muted() {
    return muted;
  },
  toggle() {
    muted = !muted;
    localStorage.setItem('recreo:mute', muted ? '1' : '0');
    if (!muted) this.click();
    return muted;
  },
  unlock() {
    try {
      ac();
    } catch {}
  },
  click: () => tone(660, 0.04, { vol: 0.04 }),
  pop: () => tone(520, 0.07, { slide: 300, vol: 0.05 }),
  tick: () => tone(880, 0.03, { vol: 0.03, type: 'triangle' }),
  reel: () => tone(300 + Math.random() * 200, 0.025, { vol: 0.03 }),
  land: () => {
    tone(523, 0.08);
    tone(784, 0.16, { at: 0.08 });
  },
  join: () => {
    tone(392, 0.06, { vol: 0.04 });
    tone(587, 0.1, { at: 0.06, vol: 0.04 });
  },
  basta: () => {
    for (let i = 0; i < 4; i++) {
      tone(988, 0.07, { at: i * 0.14, vol: 0.07 });
      tone(740, 0.07, { at: i * 0.14 + 0.07, vol: 0.07 });
    }
  },
  count: (n) => tone(n <= 1 ? 1046 : 698, 0.09, { vol: 0.05 }),
  lock: () => tone(220, 0.25, { slide: -120, vol: 0.06 }),
  vote: () => tone(330, 0.06, { slide: -80, vol: 0.05 }),
  score: (i = 0) => tone(523 + i * 60, 0.05, { vol: 0.035, type: 'triangle' }),
  turn: () => {
    [587, 740, 880].forEach((f, i) => tone(f, 0.09, { at: i * 0.09, vol: 0.06 }));
    tone(1175, 0.18, { at: 0.27, vol: 0.05, type: 'triangle' });
  },
  draw: () => tone(240, 0.06, { slide: 200, vol: 0.04, type: 'triangle' }),
  // Guerra naval: chapuzón (agua), golpe (tocado) y hundimiento.
  splash: () => {
    tone(700, 0.12, { slide: -500, vol: 0.04, type: 'triangle' });
    tone(300, 0.1, { at: 0.06, slide: -150, vol: 0.03, type: 'sine' });
  },
  boom: () => {
    tone(160, 0.22, { slide: -110, vol: 0.08 });
    tone(90, 0.3, { at: 0.04, slide: -40, vol: 0.06, type: 'sawtooth' });
  },
  sink: () => {
    [330, 262, 196, 131].forEach((f, i) => tone(f, 0.16, { at: i * 0.12, vol: 0.06 }));
  },
  fanfare: () => {
    [523, 659, 784, 1046, 784, 1046].forEach((f, i) => tone(f, i === 5 ? 0.35 : 0.12, { at: i * 0.13, vol: 0.06 }));
  },
};
