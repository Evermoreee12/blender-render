// "Kentongan Jam Dua" Part 1 — horor stickman bersambung orisinal.
// Hook penampakan -> warga berkumpul -> hantu meniru suara -> cliffhanger.
// Suara E terkunci. Gambar dioptimalkan: malam sinematik, fog, lampu jalan kedip.
export const FPS = 30;
export const LINE_STARTS = [12,126,228,360,468,589,689,848,957,1066,1188,1305,1449,1540,1649,1760,1859,1980,2122,2238,2386,2478,2591];
export const TOTAL = 2728;
export const SHOTS = [
  { id: 'telepon', a: 0, b: 847, light: 'night' },
  { id: 'sepi', a: 848, b: 1448, light: 'night' },
  { id: 'ketuk', a: 1449, b: 1979, light: 'night' },
  { id: 'pintu', a: 1980, b: 2385, light: 'night' },
  { id: 'cliff', a: 2386, b: 2727, light: 'night' },
];
export const shotAt = (f) => SHOTS.find((s) => f >= s.a && f <= s.b) || SHOTS[SHOTS.length - 1];
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const smooth = (t) => { t = clamp(t); return t * t * t * (t * (t * 6 - 15) + 10); };
const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));

export const LIGHTS = {
  night: { az: 140, el: 38, sky: '#5a6a8a', ground: '#2a241e', hemi: 0.44, sun: '#8fa8d8', sunI: 0.16,
    fog: '#141c30', fogNear: 10, fogFar: 34, skyTop: '#060b1d', skyHor: '#1d2a4a',
    sat: 0.78, gain: '#aeb8d2', lift: '#03040a', vig: 0.78, shadowExt: 6 },
};
export const lightFor = (S) => ({ ...LIGHTS[S.light] });

const CAMS = {
  telepon: [ { f: 0, pos: [0.55, 1.8, 5.6], look: [-0.1, 1.3, -1.0], fov: 44 }, { f: 847, pos: [0.25, 1.68, 4.7], look: [-0.15, 1.28, -1.0], fov: 41 } ],
  sepi: [ { f: 848, pos: [-0.7, 1.75, 5.4], look: [-0.2, 1.3, -1.0], fov: 43 }, { f: 1448, pos: [-0.35, 1.65, 4.6], look: [-0.2, 1.28, -1.0], fov: 40 } ],
  ketuk: [ { f: 1449, pos: [0.28, 1.66, 4.85], look: [-0.42, 1.26, -1.2], fov: 41 }, { f: 1979, pos: [0.12, 1.6, 4.35], look: [-0.46, 1.24, -1.2], fov: 40 } ],
  pintu: [ { f: 1980, pos: [0.45, 1.78, 5.6], look: [-0.3, 1.22, -1.1], fov: 43 }, { f: 2385, pos: [0.2, 1.66, 4.7], look: [-0.3, 1.2, -1.0], fov: 40 } ],
  cliff: [ { f: 2386, pos: [-0.35, 1.7, 4.9], look: [-0.1, 1.32, -0.9], fov: 40 }, { f: 2727, pos: [-0.1, 1.62, 4.1], look: [-0.1, 1.34, -0.9], fov: 38 } ],
};
export const camAt = (f) => {
  const S = shotAt(f), K = CAMS[S.id];
  let c;
  if (f <= K[0].f) c = { ...K[0] };
  else if (f >= K[K.length - 1].f) c = { ...K[K.length - 1] };
  else { const t = smooth((f - S.a) / Math.max(1, S.b - S.a)); c = { pos: lerp3(K[0].pos, K[1].pos, t), look: lerp3(K[0].look, K[1].look, t), fov: lerp(K[0].fov, K[1].fov, t), roll: 0 }; }
  c.flash = 0;
  c.shadowAt = [0, 0, -1];
  return c;
};
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const dofAt = (f) => ({ focus: dist(camAt(f).pos, [0, 1.3, -0.8]), cinf: 0 }); // DOF mati: hemat render, interior tajam

export const worldAt = (f) => {
  let lamp = 1;
  if (f >= 848 && f < 1449) lamp = 0.55;                       // jam dua, lampu redup
  const flick = (a, b) => { if (f >= a && f <= b) { const t=(f-a)/(b-a); lamp = 0.55 - 0.22*Math.pow(Math.max(0,Math.sin(t*Math.PI*3)),3) - 0.08*Math.sin(f*0.35); } };
  flick(1449, 1600); flick(1760, 1900); flick(2386, 2560);
  if (f > 2591) lamp = Math.max(0.04, 1 - (f - 2591) / 70);    // padam di cliffhanger
  const door = smooth((f - 2060) / 170);                        // pintu dibuka pelan-pelan
  const prints = smooth((f - 2238) / 130);                      // jejak basah muncul menuju kamar
  const sil = (f >= 1380 && f < 2060) ? Math.min(0.62, 0.14 + (f - 1380) / 900) : 0; // siluet samar mendekat di kaca buram
  const knock = (f >= 1305 && f < 1449) || (f >= 1760 && f < 1900);
  return { lamp: Math.max(0.04, lamp), door, prints, sil, knock, phone: f < 848 || f > 2591 };
};

const blinkAt = (f, seed) => { const per = 38 + (seed * 17) % 31, ph = (f + seed * 13) % per; return ph < 2 ? 0.5 : ph < 4 ? 1 : 0; };
const q = (x, n = 2) => Math.round(x * 10 ** n) / 10 ** n;
const SCALE = { dimas: 0.97, sari: 0.83, pakrt: 0.92, buhijab: 0.84, muda: 0.95, hantu: 1.14 };
const R = (T, who, o, pos, extra = {}) => ({ key: who + JSON.stringify(o), draw: (p) => T.romanFront(p, who, o), x: pos[0], y: pos[1], z: pos[2], s: SCALE[who] ?? 0.88, ground: 0, ...extra });
const SPEAKERS = ['ibu','dimas','ibu','dimas','ibu','dimas','ibu','dimas','dimas','dimas','dimas','dimas','hantu','dimas','dimas','hantu','dimas','dimas','dimas','dimas','hantu','dimas','hantu'];
export const speakerAt = (f) => {
  for (let i = LINE_STARTS.length - 1; i >= 0; i--) if (f >= LINE_STARTS[i]) return i;
  return 0;
};

export const actorsAt = (f, T) => {
  const S = shotAt(f), out = [];
  const speaking = SPEAKERS[speakerAt(f)];
  const talkBob = (who) => speaking === who ? q(Math.abs(Math.sin(f * 0.55)) * 0.012, 3) : 0;
  const idle = (seed) => q(Math.sin(f * 0.06 + seed) * 0.006, 3);
  const tremble = (seed) => q(Math.sin(f * 0.9 + seed) * 0.0025, 3);
  const dimas = (o, pos = [-1.05, 0, -0.45]) => out.push(R(T, 'dimas', { seed: 5, blink: blinkAt(f, 5), bob: talkBob('dimas') + idle(1), look: 0.5, facing: 1, ...o }, pos));
  const sari = (o, pos = [1.25, 0, -0.5]) => out.push(R(T, 'sari', { seed: 8, blink: blinkAt(f, 8), bob: talkBob('sari') + idle(4), look: -0.5, facing: -1, ...o }, pos));
  const pakrt = (o, pos = [-0.15, 0, -0.85]) => out.push(R(T, 'pakrt', { seed: 14, blink: blinkAt(f, 14), bob: talkBob('pakrt'), look: 0.3, facing: 1, ...o }, pos));
  const warga = (expr) => {
    out.push(R(T, 'buhijab', { seed: 17, expr: speaking === 'buhijab' ? 'shock' : expr, blink: blinkAt(f, 17), bob: talkBob('buhijab') + tremble(2), L: 'cheek', R: 'cheek', facing: 1, look: 0.4 }, [-1.75, 0, -1.35]));
    out.push(R(T, 'muda', { seed: 23, expr: speaking === 'muda' ? 'shock' : expr, blink: blinkAt(f, 23), bob: talkBob('muda') + tremble(5), L: 'hang', R: 'point', facing: 1, look: 0.45 }, [0.72, 0, -1.45]));
  };
  const hover = q(0.16 + Math.sin(f * 0.045) * 0.045, 3);
  const hantuFar = (o = {}) => out.push(R(T, 'hantu', { seed: 31, expr: 'ghost', blink: 0, bob: 0, look: 0, facing: 0, L: 'hang', R: 'hang', headTilt: q(6 * Math.sin(f * 0.02), 1), ...o },
    [1.3, hover, -1.55], { blob: false, shadow: false, tint: '#cfd8e8', alpha: 0.96 }));
  const hantuNear = (pos) => out.push(R(T, 'hantu', { seed: 31, expr: 'ghost', blink: 0, bob: 0, look: 0, facing: 0, L: 'hang', R: 'hang', headTilt: q(7 * Math.sin(f * 0.025), 1) },
    pos, { blob: false, shadow: false, tint: '#d7e0f0', alpha: 0.98, order: 4 }));

  switch (S.id) {
    case 'telepon':
      dimas({ expr: speaking === 'ibu' ? 'neutral' : 'squint', L: 'temple', R: 'hang', look: 0.3 }, [0.18, 0, -0.6]);
      break;
    case 'sepi':
      dimas({ expr: 'neutral', L: 'hang', R: 'hang', look: -0.2 }, [-0.62, 0, -0.35]);
      break;
    case 'ketuk':
      dimas({ expr: 'shock', L: 'point', R: 'temple', facing: -1, look: -0.7, bob: talkBob('dimas') + tremble(1) }, [0.28, 0, -0.55]);
      break;
    case 'pintu':
      dimas({ expr: 'shock', L: 'point', R: 'hang', facing: -1, look: -0.6, bob: talkBob('dimas') + tremble(1) }, [0.42, 0, -0.45]);
      break;
    case 'cliff':
      // hantu tidak ditampilkan: hanya bayangan menutupi Dimas (fx di main.js)
      dimas({ expr: 'shock', L: 'cheek', R: 'cheek', look: 0.4, bob: talkBob('dimas') + tremble(1) }, [0.32, 0, -0.4]);
      break;
  }
  return out;
};
export const fxAt = (f, T) => [];
