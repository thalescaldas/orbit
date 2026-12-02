// Via Láctea · mundo lunar.
// Tudo vive em coordenadas de superfície: `s` é a distância ao longo do
// equador da Lua (metros no raio de referência) e `a` é a altitude acima
// desse raio. A mesma função de relevo serve à órbita, à descida, à
// caminhada e à decolagem, então o contorno nunca muda entre as etapas.

export const R = 4000;                 // raio lunar aproximado (escala de jogo)
export const L = 2 * Math.PI * R;      // circunferência
export const SITE = 1800;              // centro da zona de pouso
export const PAD_HALF = 10;            // meia largura do platô de pouso
export const CRATER = { offset: 115, r: 40, depth: 15, rim: 4.2 };
export const EARTH_OFFSET = CRATER.offset + 17.7;
export const G_MOON = 1.62;
export const SUN_ELEVATION_AT_SITE = 12 * Math.PI / 180;

// Nave: origem no centro de massa; pés a 4,2 m abaixo dele.
export const SHIP = { com: 4.2, height: 9.6, hatchX: 2.9 };

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
export const wrap = (d) => d - L * Math.round(d / L);
export const damp = (k, dt) => 1 - Math.exp(-k * dt);

export function rng(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const random = rng(20261202);
const pick = (a, b) => a + (b - a) * random();

// Ondas periódicas (k inteiro fecha a volta na Lua).
const waves = [];
function band(count, kMin, kMax, ampMax, ampMin) {
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : i / (count - 1);
    const k = Math.round(kMin * Math.pow(kMax / kMin, t) * pick(0.9, 1.1));
    waves.push({ mid: kMin >= 60 && kMin < 800, w: TAU * k / L, len: L / k, amp: ampMax * Math.pow(ampMin / ampMax, t) * pick(0.8, 1.15), phase: pick(0, TAU) });
  }
}
band(7, 3, 42, 62, 9);
band(8, 60, 600, 6, 1);
band(8, 800, 5000, 0.7, 0.12);
band(5, 6000, 14000, 0.07, 0.035);

// Crateras do perfil, longe da zona de pouso.
const craters = [];
function scatter(count, rMin, rMax, depthK, rimK, clearance) {
  let guard = 0;
  while (craters.length < count + (scatter.base ?? 0) && guard++ < 4000) {
    const s = pick(0, L);
    const r = rMin * Math.pow(rMax / rMin, Math.pow(random(), 1.6));
    if (Math.abs(wrap(s - SITE - 60)) < clearance + r * 1.6) continue;
    craters.push({ s, r, depth: r * depthK * pick(0.75, 1.2), rim: r * rimK * pick(0.7, 1.3) });
  }
  scatter.base = craters.length;
}
scatter(24, 120, 640, 0.17, 0.05, 520);
scatter(46, 14, 90, 0.22, 0.06, 260);
scatter(60, 3, 12, 0.2, 0.06, 150);

// O percurso: crateras e rochas desenhadas à mão perto da zona de pouso.
craters.push({ s: SITE + CRATER.offset, r: CRATER.r, depth: CRATER.depth, rim: CRATER.rim, overlook: true });
craters.push({ s: SITE + 31, r: 4.5, depth: 0.9, rim: 0.32 });
craters.push({ s: SITE - 34, r: 6, depth: 1.2, rim: 0.4 });
craters.push({ s: SITE + 196, r: 7, depth: 1.4, rim: 0.4 });
const rocks = [
  { s: SITE + 44, h: 1.25, w: 1.5 },
  { s: SITE + 46.4, h: 0.55, w: 1.1 },
  { s: SITE + 58, h: 0.75, w: 1.2 },
  { s: SITE - 22, h: 0.9, w: 1.4 },
  { s: SITE + 172, h: 1.1, w: 1.6 },
];

function craterProfile(x, depth, rim) {
  const bowl = -depth * (1 - smoothstep(0.12, 1.0, x));
  const lip = rim * Math.exp(-(((x - 0.97) / 0.2) ** 2));
  return bowl + lip;
}

// Perto do percurso o relevo médio fica mais calmo, para a caminhada ser legível.
const pathCalm = (s) => 1 - 0.88 * smoothstep(300, 170, Math.abs(wrap(s - SITE - 60)));

const fade = (len, lod) => (lod <= 0 ? 1 : smoothstep(lod * 1.5, lod * 3, len));

function raw(s, lod) {
  let h = 0;
  const calm = pathCalm(s);
  for (let i = 0; i < waves.length; i++) {
    const w = waves[i];
    const f = fade(w.len, lod);
    if (f <= 0) continue;
    h += w.amp * f * (w.mid ? calm : 1) * Math.sin(w.w * s + w.phase);
  }
  for (let i = 0; i < craters.length; i++) {
    const c = craters[i];
    const d = Math.abs(wrap(s - c.s));
    if (d > c.r * 1.6) continue;
    const f = fade(c.r * 1.4, lod);
    if (f <= 0) continue;
    h += f * craterProfile(d / c.r, c.depth, c.rim);
  }
  for (let i = 0; i < rocks.length; i++) {
    const r = rocks[i];
    const d = Math.abs(wrap(s - r.s)) / r.w;
    if (d >= 1) continue;
    const f = fade(r.w * 2, lod);
    if (f <= 0) continue;
    h += f * r.h * Math.pow(1 - d ** 4, 0.55);
  }
  return h;
}

export const PAD_H = raw(SITE, 0);

/** Altura do relevo em `s`. `lod` (metros) suaviza detalhes menores que a amostragem. */
export function terrain(s, lod = 0) {
  const h = raw(s, lod);
  const d = Math.abs(wrap(s - SITE));
  if (d >= PAD_HALF + 14) return h;
  return lerp(h, PAD_H, smoothstep(PAD_HALF + 14, PAD_HALF, d));
}

/** Versão rápida para desenhar um trecho: pré-filtra ondas e crateras. */
export function sampler(s0, s1, lod) {
  const mid = (s0 + s1) / 2;
  const half = (s1 - s0) / 2;
  const near = (c, reach) => half >= L / 2 || Math.abs(wrap(c - mid)) < half + reach;
  const ws = [];
  const wm = [];
  for (const w of waves) { const f = fade(w.len, lod); if (f > 0) (w.mid ? wm : ws).push(w.w, w.amp * f, w.phase); }
  const cs = [];
  for (const c of craters) {
    const f = fade(c.r * 1.4, lod);
    if (f > 0 && near(c.s, c.r * 1.6)) cs.push({ s: c.s, r: c.r, depth: c.depth * f, rim: c.rim * f });
  }
  const rs = [];
  for (const r of rocks) { const f = fade(r.w * 2, lod); if (f > 0 && near(r.s, r.w)) rs.push({ s: r.s, w: r.w, h: r.h * f }); }
  return (s) => {
    let h = 0;
    for (let i = 0; i < ws.length; i += 3) h += ws[i + 1] * Math.sin(ws[i] * s + ws[i + 2]);
    if (wm.length) {
      let m = 0;
      for (let i = 0; i < wm.length; i += 3) m += wm[i + 1] * Math.sin(wm[i] * s + wm[i + 2]);
      h += m * pathCalm(s);
    }
    for (let i = 0; i < cs.length; i++) {
      const c = cs[i];
      const d = Math.abs(wrap(s - c.s));
      if (d < c.r * 1.6) h += craterProfile(d / c.r, c.depth, c.rim);
    }
    for (let i = 0; i < rs.length; i++) {
      const r = rs[i];
      const d = Math.abs(wrap(s - r.s)) / r.w;
      if (d < 1) h += r.h * Math.pow(1 - d ** 4, 0.55);
    }
    const d = Math.abs(wrap(s - SITE));
    if (d >= PAD_HALF + 14) return h;
    return lerp(h, PAD_H, smoothstep(PAD_HALF + 14, PAD_HALF, d));
  };
}

export const RIM_S = CRATER.offset - CRATER.r * 0.97;   // relativo à zona de pouso
export const RIM_H = terrain(SITE + RIM_S);

export function slope(s) {
  return (terrain(s + 0.05) - terrain(s - 0.05)) / 0.1;
}

// Direção do Sol: ângulo a partir da vertical local, positivo para +s.
// O Sol fica baixo a oeste (-s): ilumina a subida até a cratera e projeta
// sombras longas para leste. Quem vem de leste em órbita vê o amanhecer.
const SUN_BETA_SITE = -(Math.PI / 2 - SUN_ELEVATION_AT_SITE);
export function sunBeta(s) {
  let b = SUN_BETA_SITE - (s - SITE) / R;
  b -= TAU * Math.round(b / TAU);
  return b;
}

// Textura da face do disco (vista de longe): crateras e mares.
export const faceCraters = [];
export const maria = [];
{
  for (let i = 0; i < 110; i++) {
    faceCraters.push({ ang: pick(0, TAU), rad: R * pick(0.5, 0.975), r: 20 + 230 * Math.pow(random(), 2.4) });
  }
  for (let i = 0; i < 9; i++) maria.push({ ang: pick(0, TAU), rad: R * pick(0.35, 0.85), r: pick(500, 1300) });
}
