// Via Láctea · desenho em Canvas 2D.
// Uma única câmera em coordenadas de superfície (s, a, V = altura da vista
// em metros) desenha a Lua inteira em órbita e o relevo de perto, sem trocar
// de cena. A luz do Sol e as sombras saem do mesmo contorno.

import {
  R, L, TAU, SITE, SHIP, EARTH_OFFSET, PAD_H, RIM_H,
  clamp, lerp, smoothstep, wrap, rng, sampler, sunBeta, faceCraters, maria,
} from "./world.js";

// A Terra fica no infinito: não acompanha o zoom, só o deslocamento da câmera.
// Assim ela entra no quadro quando o astronauta chega à borda da cratera.
const EARTH_PX_PER_M = 0.0081;   // fração da largura da tela por metro
const EARTH_A = RIM_H + 26;
const MAX_SAMPLES = 5200;

// Cinzas minerais. O azul fica reservado para a Terra.
const GROUND = [
  [0, [15, 16, 18]], [0.44, [17, 17, 19]], [0.5, [23, 23, 24]], [0.56, [42, 41, 39]],
  [0.63, [62, 61, 58]], [0.78, [100, 98, 93]], [1, [146, 143, 135]],
];
const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const mix = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];

const LAYERS = [
  { p: 0.12, anchor: -20.6, waves: [[0.0041, 15, 1.2], [0.011, 7, 0.3], [0.023, 3.5, 2.1], [0.061, 1.2, 0.7]], peak: 9, color: [22, 22, 23], edge: [150, 146, 138] },
  { p: 0.24, anchor: -12.6, waves: [[0.0093, 5, 2.5], [0.027, 2.4, 0.9], [0.07, 0.9, 1.7], [0.16, 0.25, 0.2]], peak: 2.5, color: [17, 17, 18], edge: [160, 156, 147] },
  { p: 0.45, anchor: -6, waves: [[0.021, 1.6, 0.4], [0.055, 0.8, 2.9], [0.13, 0.35, 1.1], [0.31, 0.1, 0.5]], peak: 0.9, color: [13, 13, 14], edge: [170, 165, 155] },
];

function ridge(layer, u) {
  let h = 0;
  for (const [f, amp, ph] of layer.waves) h += amp * Math.sin(u * f + ph);
  return h + layer.peak * (1 - Math.abs(Math.sin(u * layer.waves[0][0] * 1.7 + 0.4)));
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext("2d", { alpha: false });
  let W = 1, H = 1, ratio = 1, base = 1, vignette = null;

  const stars = [];
  {
    const r = rng(77);
    for (let i = 0; i < 240; i++) {
      const ang = r() * TAU, d = Math.sqrt(r());
      stars.push({ x: Math.cos(ang) * d, y: Math.sin(ang) * d, size: 0.35 + r() ** 4 * 1.2, alpha: 0.15 + r() ** 2.2 * 0.75, tint: r(), tw: r() * TAU });
    }
  }

  let S = new Float64Array(0), Hs = new Float64Array(0), lineR = new Float64Array(0), lineL = new Float64Array(0), Lit = new Float32Array(0);
  function ensure(n) {
    if (S.length >= n) return;
    S = new Float64Array(n); Hs = new Float64Array(n); lineR = new Float64Array(n); lineL = new Float64Array(n); Lit = new Float32Array(n);
  }

  function resize() {
    W = Math.max(1, window.innerWidth);
    H = Math.max(1, window.innerHeight);
    ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    const maxPixels = 2.6e6;
    if (W * H * ratio * ratio > maxPixels) ratio = Math.sqrt(maxPixels / (W * H));
    canvas.width = Math.round(W * ratio);
    canvas.height = Math.round(H * ratio);
    base = Math.min(H, W / 1.3);
    vignette = null;
  }

  function draw(scene) {
    const { cam, time } = scene;
    const z = base / cam.V;
    const cx = W / 2, cy = H / 2;
    const RC = R + cam.a;
    const X = (s, a) => cx + (R + a) * Math.sin((s - cam.s) / R) * z;
    const Y = (s, a) => cy - ((R + a) * Math.cos((s - cam.s) / R) - RC) * z;
    const rot = (s) => (s - cam.s) / R;
    const surface = 1 - smoothstep(70, 240, cam.V);
    const orbit = smoothstep(260, 900, cam.V);
    const betaC = sunBeta(cam.s);
    const sunX = Math.sin(betaC), sunY = -Math.cos(betaC);
    const diag = Math.hypot(W, H);

    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#040506";
    ctx.fillRect(0, 0, W, H);

    // Estrelas: no infinito, só giram com a câmera.
    {
      const th = cam.s / R, c = Math.cos(th), sn = Math.sin(th), D = diag / 2;
      const dim = 1 - 0.35 * surface;
      for (const st of stars) {
        const x = cx + (st.x * c - st.y * sn) * D;
        const y = cy - (st.x * sn + st.y * c) * D;
        if (x < -2 || y < -2 || x > W + 2 || y > H + 2) continue;
        const a = st.alpha * dim * (0.92 + 0.08 * Math.sin(time * 0.7 + st.tw));
        ctx.fillStyle = st.tint > 0.85 ? `rgba(255,236,214,${a})` : st.tint < 0.1 ? `rgba(220,230,255,${a})` : `rgba(235,235,232,${a})`;
        ctx.fillRect(x, y, st.size, st.size);
      }
    }

    // Sol: um brilho contido além da borda da tela.
    {
      const D = diag * 0.6;
      const sx = cx + sunX * D, sy = cy + sunY * D;
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, diag * 0.5);
      g.addColorStop(0, "rgba(255,238,212,0.13)");
      g.addColorStop(0.35, "rgba(255,232,205,0.035)");
      g.addColorStop(1, "rgba(255,232,205,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    if (surface > 0.01) drawEarth(scene, z, cx, cy, surface, sunX, sunY);
    if (surface > 0.01) drawLayers(cam, z, cx, cy, surface, sunX);

    // ---------- Relevo ----------
    let phMin = Infinity, phMax = -Infinity;
    const centerY = cy + RC * z;
    const full = centerY > -20 && centerY < H + 20;
    if (!full) {
      const steps = 14;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        for (const [px, py] of [[t * W, 0], [t * W, H], [0, t * H], [W, t * H]]) {
          const xp = (px - cx) / z, yp = (cy - py) / z + RC;
          const ph = Math.atan2(xp, yp);
          if (ph < phMin) phMin = ph;
          if (ph > phMax) phMax = ph;
        }
      }
    }
    let s0, s1;
    if (full) { s0 = cam.s - L / 2; s1 = cam.s + L / 2; }
    else { s0 = cam.s + phMin * R; s1 = cam.s + phMax * R; }
    const span = s1 - s0;
    const margin = full ? 0 : clamp(span * 0.3, 120, 1400);
    let ds = Math.max(2.4 / z, 0.04);
    if ((span + 2 * margin) / ds > MAX_SAMPLES - 4) ds = (span + 2 * margin) / (MAX_SAMPLES - 4);
    const first = Math.floor((s0 - margin) / ds) * ds;
    const n = Math.ceil((span + 2 * margin) / ds) + 2;
    ensure(n);
    const h = sampler(first, first + n * ds, ds);
    for (let i = 0; i < n; i++) { S[i] = first + i * ds; Hs[i] = h(S[i]); }

    // Sombras: varredura em direção ao Sol, com a curvatura embutida na
    // elevação local, mais caixas para a nave e o astronauta.
    const occluders = [];
    const shipBox = scene.ship.visible && cam.V < 600 ? { s: scene.ship.s, hw: 1.9, bottom: scene.ship.a - 2.6, top: scene.ship.a + 4.9 } : null;
    if (shipBox) occluders.push(shipBox);
    if (scene.astro.visible) occluders.push({ s: scene.astro.s, hw: 0.22, bottom: scene.astro.a, top: scene.astro.a + 1.75 });
    let carry = -Infinity;
    for (let i = n - 1; i >= 0; i--) {
      const b = sunBeta(S[i]);
      const sr = Math.sin(b), su = Math.cos(b);
      const t = sr > 0.02 ? clamp(su / sr, -8, 60) : 60;
      carry -= ds * t;
      lineR[i] = carry;
      if (Hs[i] > carry) carry = Hs[i];
    }
    carry = -Infinity;
    for (let i = 0; i < n; i++) {
      const b = sunBeta(S[i]);
      const sr = -Math.sin(b), su = Math.cos(b);
      const t = sr > 0.02 ? clamp(su / sr, -8, 60) : 60;
      carry -= ds * t;
      lineL[i] = carry;
      if (Hs[i] > carry) carry = Hs[i];
    }
    const shadowLine = (i) => (Math.sin(sunBeta(S[i])) >= 0 ? lineR[i] : lineL[i]);
    const occluded = (s, a, list = occluders) => {
      const b = sunBeta(s);
      const sr = Math.sin(b), su = Math.cos(b);
      if (Math.abs(sr) < 0.02) return false;
      const dir = Math.sign(sr), t = su / Math.abs(sr);
      for (const o of list) {
        const d0 = (o.s - o.hw - s) * dir, d1 = (o.s + o.hw - s) * dir;
        const near = Math.max(0.05, Math.min(d0, d1)), far = Math.max(d0, d1);
        if (far <= 0.05) continue;
        const y0 = a + near * t, y1 = a + far * t;
        if (Math.max(y0, y1) >= o.bottom && Math.min(y0, y1) <= o.top) return true;
      }
      return false;
    };
    // Luz de um ponto qualquer, só pelo relevo (para a nave e o astronauta).
    const lightAt = (s, a) => {
      const i = Math.round((s - first) / ds);
      if (i < 0 || i >= n) return smoothstep(-0.05, 0.05, Math.cos(sunBeta(s)));
      const soft = Math.max(0.3, ds);
      return smoothstep(-soft, soft, a - shadowLine(i));
    };

    for (let i = 0; i < n; i++) {
      const b = sunBeta(S[i]);
      const su = Math.cos(b), sr = Math.sin(b);
      if (su < -0.3 || Hs[i] < shadowLine(i) - 0.02) { Lit[i] = 0; continue; }
      const hp = (Hs[Math.min(n - 1, i + 1)] - Hs[Math.max(0, i - 1)]) / (2 * ds);
      let I = (-hp * sr + su) / Math.sqrt(1 + hp * hp);
      if (I <= 0) { Lit[i] = 0; continue; }
      if (occluders.length && cam.V < 600 && occluded(S[i], Hs[i])) { Lit[i] = 0; continue; }
      Lit[i] = 0.3 + 0.7 * Math.pow(Math.min(1, I), 0.7);
    }

    let iA = Math.max(0, Math.floor((s0 - first) / ds) - 2);
    let iB = Math.min(n - 1, Math.ceil((s1 - first) / ds) + 2);
    if (full) { iA = 0; iB = n - 1; }

    const ground = new Path2D();
    ground.moveTo(X(S[iA], Hs[iA]), Y(S[iA], Hs[iA]));
    for (let i = iA + 1; i <= iB; i++) ground.lineTo(X(S[i], Hs[i]), Y(S[i], Hs[i]));
    if (!full) {
      const depth = Math.min(R, (diag / z) * 1.6);
      const steps = 24;
      for (let k = 0; k <= steps; k++) {
        const s = lerp(S[iB], S[iA], k / steps);
        ground.lineTo(X(s, -depth), Y(s, -depth));
      }
    }
    ground.closePath();

    // Face do disco iluminada pelo Sol (a mesma luz vale de perto).
    {
      const ccx = cx, ccy = centerY, rz = R * z;
      const g = ctx.createLinearGradient(ccx - sunX * rz, ccy - sunY * rz, ccx + sunX * rz, ccy + sunY * rz);
      for (const [t, c] of GROUND) g.addColorStop(t, rgb(c));
      ctx.fillStyle = g;
      ctx.fill(ground);
    }

    ctx.save();
    ctx.clip(ground);
    if (orbit > 0.01) drawFace(cam, z, cx, cy, RC, orbit, betaC, sunX, sunY);
    if (surface > 0.01) {
      const gy = Y(cam.s, h(cam.s));
      const g = ctx.createLinearGradient(0, gy - H * 0.1, 0, gy + H * 0.45);
      g.addColorStop(0, `rgba(3,3,4,${0.28 * surface})`);
      g.addColorStop(1, `rgba(3,3,4,${0.66 * surface})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    // Luz rasante: só as encostas voltadas para o Sol e fora de sombra
    // projetada ganham a faixa clara; o resto fica no cinza escuro do solo.
    {
      const levels = 6;
      const paths = Array.from({ length: levels }, () => new Path2D());
      const glow = new Path2D();
      const used = new Uint8Array(levels);
      let prev = -1;
      let any = false;
      for (let i = iA; i < iB; i++) {
        const l = Math.min(Lit[i], Lit[i + 1]);
        const k = l <= 0 ? -1 : Math.min(levels - 1, Math.floor(l * levels));
        if (k >= 0) {
          const x0 = X(S[i], Hs[i]), y0 = Y(S[i], Hs[i]);
          const x1 = X(S[i + 1], Hs[i + 1]), y1 = Y(S[i + 1], Hs[i + 1]);
          if (k !== prev) paths[k].moveTo(x0, y0);
          paths[k].lineTo(x1, y1);
          if (prev < 0) glow.moveTo(x0, y0);
          glow.lineTo(x1, y1);
          used[k] = 1;
          any = true;
        }
        prev = k;
      }
      const wide = clamp(z * 1.0, 2.5, 20);
      const thin = clamp(z * 0.08, 1.1, 2.4);
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      if (any) {
        ctx.strokeStyle = "rgba(214,207,192,0.1)";
        ctx.lineWidth = wide * 2;
        ctx.stroke(glow);
        ctx.strokeStyle = "rgba(224,217,202,0.14)";
        ctx.lineWidth = wide * 0.8;
        ctx.stroke(glow);
      }
      for (let k = 0; k < levels; k++) {
        if (!used[k]) continue;
        const l = (k + 0.5) / levels;
        ctx.strokeStyle = `rgba(240,234,220,${0.25 + 0.65 * l})`;
        ctx.lineWidth = thin * 2;
        ctx.stroke(paths[k]);
      }
    }
    ctx.restore();

    // Contorno ambiente, para ler o relevo também na noite lunar.
    {
      const edge = new Path2D();
      edge.moveTo(X(S[iA], Hs[iA]), Y(S[iA], Hs[iA]));
      for (let i = iA + 1; i <= iB; i++) edge.lineTo(X(S[i], Hs[i]), Y(S[i], Hs[i]));
      ctx.strokeStyle = "rgba(150,155,165,0.12)";
      ctx.lineWidth = 1;
      ctx.stroke(edge);
    }

    // ---------- Zona de pouso ----------
    const site = scene.site;
    {
      const k = Math.max(1, 1.6 / (0.12 * z));
      for (const side of [-1, 1]) {
        const s = site + side * 9.5;
        const g0 = h(s);
        const x = X(s, g0), y = Y(s, g0);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot(s));
        ctx.scale(z, z);
        if (z > 3) {
          ctx.fillStyle = "#4b4a47";
          ctx.fillRect(-0.05, -1.1, 0.1, 1.1);
          ctx.fillRect(-0.25, -0.06, 0.5, 0.06);
        }
        const blink = 0.5 + 0.5 * Math.sin(time * 3.2 + (side > 0 ? Math.PI : 0));
        const on = 0.35 + 0.65 * blink * blink;
        const rr = 0.12 * k;
        ctx.globalCompositeOperation = "lighter";
        const g = ctx.createRadialGradient(0, -1.15, 0, 0, -1.15, rr * 4);
        g.addColorStop(0, `rgba(255,196,120,${0.9 * on})`);
        g.addColorStop(0.25, `rgba(255,170,90,${0.25 * on})`);
        g.addColorStop(1, "rgba(255,160,80,0)");
        ctx.fillStyle = g;
        ctx.fillRect(-rr * 4, -1.15 - rr * 4, rr * 8, rr * 8);
        ctx.globalCompositeOperation = "source-over";
        ctx.restore();
      }
    }

    // ---------- Objetos ----------
    const sunLocal = (r) => ({ x: Math.sin(betaC - r), y: -Math.cos(betaC - r) });
    let astroLight = 1;
    if (scene.astro.visible) {
      const a = scene.astro;
      astroLight = lightAt(a.s, a.a + 1.1);
      if (shipBox && occluded(a.s, a.a + 1.1, [shipBox])) astroLight *= 0.2;
    }

    if (scene.ship.visible) {
      const sh = scene.ship;
      const x = X(sh.s, sh.a), y = Y(sh.s, sh.a);
      const r = rot(sh.s) + sh.ang;
      const truePx = z * SHIP.height;
      const minPx = 30;
      const px = Math.pow(truePx ** 4 + minPx ** 4, 0.25) / SHIP.height;
      const light = lightAt(sh.s, sh.a + 1);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(r);
      ctx.scale(px, px);
      drawShip(ctx, sh, px, light, sunLocal(r), time);
      ctx.restore();
    }

    if (scene.astro.visible) {
      const a = scene.astro;
      ctx.save();
      ctx.globalAlpha = a.alpha;
      ctx.translate(X(a.s, a.a), Y(a.s, a.a));
      ctx.rotate(rot(a.s));
      ctx.scale(z * a.facing, z);
      drawAstronaut(ctx, a, astroLight, a.facing * Math.sign(sunX || 1), z);
      ctx.restore();
    }

    // Poeira: balística, sem ar para segurá-la.
    if (scene.particles.length) {
      for (const p of scene.particles) {
        const k = p.life / p.max;
        const alpha = p.alpha * Math.min(1, k * 3) * (p.settled ? k : 1);
        if (alpha <= 0.01) continue;
        const r = Math.max(0.6, p.size * z);
        const lum = p.lit ? 1 : 0.45;
        ctx.fillStyle = `rgba(${170 * lum + 30 | 0},${165 * lum + 30 | 0},${155 * lum + 30 | 0},${alpha})`;
        ctx.beginPath();
        ctx.arc(X(p.s, p.a), Y(p.s, p.a), r, 0, TAU);
        ctx.fill();
      }
    }

    // Marcador discreto da zona de pouso visto da órbita.
    if (scene.padMarker > 0.01) {
      const gs = h(site);
      let x = X(site, gs), y = Y(site, gs);
      const inside = x > 40 && x < W - 40 && y > 40 && y < H - 40;
      ctx.save();
      ctx.font = "500 10px 'IBM Plex Mono', ui-monospace, monospace";
      ctx.textAlign = "center";
      const a = scene.padMarker * (scene.inRange ? 0.95 : 0.6);
      ctx.fillStyle = `rgba(238,232,220,${a})`;
      ctx.strokeStyle = `rgba(238,232,220,${a})`;
      ctx.lineWidth = 1;
      if (inside) {
        const ty = y - 34;
        ctx.beginPath();
        ctx.moveTo(x - 5, ty); ctx.lineTo(x, ty + 6); ctx.lineTo(x + 5, ty);
        ctx.stroke();
        ctx.fillText("ZONA DE POUSO", x, ty - 8);
      } else if (scene.padHint) {
        // Fora da tela: só a direção ao longo da órbita.
        const dir = wrap(site - cam.s) > 0 ? 1 : -1;
        const ex = dir > 0 ? W - 44 : 44;
        const ey = clamp(y, 90, H * 0.55);
        ctx.translate(ex, ey);
        ctx.beginPath();
        ctx.moveTo(-4 * dir, -6); ctx.lineTo(4 * dir, 0); ctx.lineTo(-4 * dir, 6);
        ctx.stroke();
        ctx.textAlign = dir > 0 ? "right" : "left";
        ctx.fillText("ZONA DE POUSO", -14 * dir, 3.5);
      }
      ctx.restore();
    }

    // Vinheta suave.
    if (!vignette) {
      vignette = ctx.createRadialGradient(cx, cy, diag * 0.3, cx, cy, diag * 0.62);
      vignette.addColorStop(0, "rgba(0,0,0,0)");
      vignette.addColorStop(1, "rgba(0,0,0,0.42)");
    }
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, W, H);

    return { z, ds, samples: n };
  }

  // ---------- Camadas de fundo (só perto do chão) ----------
  function drawLayers(cam, z, cx, cy, alpha, sunX) {
    for (const layer of LAYERS) {
      const zp = z * layer.p;
      const baseY = cy + (cam.a - (PAD_H + layer.anchor)) * zp;
      const step = 4;
      const pts = [];
      for (let x = -step; x <= W + step; x += step) {
        const u = cam.s + (x - cx) / zp;
        pts.push(x, baseY - ridge(layer, u) * zp);
      }
      ctx.globalAlpha = alpha;
      const path = new Path2D();
      path.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) path.lineTo(pts[i], pts[i + 1]);
      path.lineTo(W + step, H);
      path.lineTo(-step, H);
      path.closePath();
      let top = Infinity;
      for (let i = 1; i < pts.length; i += 2) top = Math.min(top, pts[i]);
      const g = ctx.createLinearGradient(0, top, 0, baseY + 80);
      g.addColorStop(0, rgb(mix(layer.color, [40, 39, 37], 0.6)));
      g.addColorStop(1, rgb(layer.color));
      ctx.fillStyle = g;
      ctx.fill(path);
      // Arestas voltadas para o Sol.
      ctx.lineWidth = 1.4;
      ctx.lineCap = "round";
      const dir = Math.sign(sunX) || 1;
      for (let i = 0; i < pts.length - 2; i += 2) {
        const dy = (pts[i + 3] - pts[i + 1]) / step * dir;
        if (dy <= 0.02) continue;
        const l = clamp(dy * 1.6, 0, 1);
        ctx.strokeStyle = rgb(layer.edge, 0.55 * l);
        ctx.beginPath();
        ctx.moveTo(pts[i], pts[i + 1] + 0.5);
        ctx.lineTo(pts[i + 2], pts[i + 3] + 0.5);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }

  // ---------- Terra ----------
  function drawEarth(scene, z, cx, cy, alpha, sunX, sunY) {
    const { cam } = scene;
    const x = cx + wrap(scene.site + EARTH_OFFSET - cam.s) * W * EARTH_PX_PER_M;
    const y = cy + (cam.a - EARTH_A) * (base / 32) * 0.2;
    const r = base * 0.05;
    if (x < -r * 3 || x > W + r * 3 || y < -r * 3 || y > H + r * 3) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    // Halo muito leve.
    const halo = ctx.createRadialGradient(0, 0, r * 0.9, 0, 0, r * 1.5);
    halo.addColorStop(0, "rgba(120,170,230,0.12)");
    halo.addColorStop(1, "rgba(120,170,230,0)");
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(0, 0, r * 1.5, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU);
    ctx.fillStyle = "#121d2c";
    ctx.fill();
    ctx.clip();
    // Fase: iluminada pelo lado do Sol.
    const ang = sunX >= 0 ? -0.24 : Math.PI + 0.24;
    ctx.rotate(ang);
    const lit = new Path2D();
    lit.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
    lit.ellipse(0, 0, r * 0.38, r, 0, Math.PI / 2, Math.PI * 1.5);
    const g = ctx.createLinearGradient(-r, 0, r, 0);
    g.addColorStop(0, "#3c6c9d");
    g.addColorStop(0.55, "#7fa9d4");
    g.addColorStop(1, "#b5d0ea");
    ctx.fillStyle = g;
    ctx.fill(lit);
    ctx.save();
    ctx.clip(lit);
    ctx.rotate(-ang);
    // Continentes e nuvens suaves.
    ctx.fillStyle = "rgba(104,122,90,0.42)";
    ctx.beginPath(); ctx.ellipse(-r * 0.2, -r * 0.3, r * 0.3, r * 0.18, 0.7, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-r * 0.05, r * 0.28, r * 0.15, r * 0.3, -0.25, 0, TAU); ctx.fill();
    ctx.fillStyle = "rgba(244,248,252,0.28)";
    for (const [cx0, cy0, rx, ry, a] of [[-0.45, -0.55, 0.38, 0.07, -0.2], [0.1, -0.05, 0.42, 0.06, 0.15], [-0.35, 0.5, 0.3, 0.06, -0.1], [0.3, 0.62, 0.25, 0.05, 0.2], [-0.6, 0.1, 0.2, 0.09, 0.4]]) {
      ctx.beginPath(); ctx.ellipse(r * cx0, r * cy0, r * rx, r * ry, a, 0, TAU); ctx.fill();
    }
    // Terminador suave.
    const tg = ctx.createLinearGradient(r * 0.35, 0, -r * 0.42, 0);
    tg.addColorStop(0, "rgba(18,29,44,0)");
    tg.addColorStop(1, "rgba(18,29,44,0.6)");
    ctx.rotate(ang);
    ctx.fillStyle = tg;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
    // Atmosfera fina no lado iluminado.
    ctx.strokeStyle = "rgba(170,205,245,0.5)";
    ctx.lineWidth = Math.max(1, r * 0.05);
    ctx.beginPath(); ctx.arc(0, 0, r - ctx.lineWidth / 2, -Math.PI / 2 + 0.25, Math.PI / 2 - 0.25); ctx.stroke();
    ctx.restore();
  }

  // ---------- Face do disco (relevo reconhecível de longe) ----------
  function drawFace(cam, z, cx, cy, RC, alpha, betaC, sunX, sunY) {
    const th = cam.s / R;
    for (const m of maria) {
      const ph = m.ang - th;
      const x = cx + m.rad * Math.sin(ph) * z, y = cy - (m.rad * Math.cos(ph) - RC) * z;
      const rr = m.r * z;
      if (x < -rr || x > W + rr || y < -rr || y > H + rr) continue;
      const g = ctx.createRadialGradient(x, y, 0, x, y, rr);
      g.addColorStop(0, `rgba(10,10,12,${0.3 * alpha})`);
      g.addColorStop(1, "rgba(10,10,12,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    }
    ctx.lineCap = "round";
    for (const c of faceCraters) {
      const ph = c.ang - th;
      const x = cx + c.rad * Math.sin(ph) * z, y = cy - (c.rad * Math.cos(ph) - RC) * z;
      const rr = c.r * z;
      if (rr < 1.2 || x < -rr || x > W + rr || y < -rr || y > H + rr) continue;
      const day = smoothstep(-0.02, 0.35, Math.cos(ph - betaC));
      if (day <= 0.01) continue;
      const sa = Math.atan2(sunY, sunX);
      ctx.fillStyle = `rgba(0,0,0,${0.08 * alpha * day})`;
      ctx.beginPath(); ctx.arc(x, y, rr, 0, TAU); ctx.fill();
      ctx.lineWidth = Math.max(1, rr * 0.09);
      ctx.strokeStyle = `rgba(0,0,0,${0.15 * alpha * day})`;
      ctx.beginPath(); ctx.arc(x, y, rr * 0.93, sa - 1.1, sa + 1.1); ctx.stroke();
      ctx.strokeStyle = `rgba(225,220,208,${0.11 * alpha * day})`;
      ctx.beginPath(); ctx.arc(x, y, rr * 0.93, sa + Math.PI - 1.0, sa + Math.PI + 1.0); ctx.stroke();
    }
  }

  return { resize, draw, get size() { return { W, H, base }; } };
}

// ---------- Nave ----------
// Unidades em metros, origem no centro de massa, y para baixo.
const HULL = [146, 143, 137];
const HULL_LIT = [226, 222, 213];
const HULL_DARK = [38, 39, 42];

function hullFill(ctx, sun, light, lo = HULL_DARK, mid = HULL, hi = HULL_LIT) {
  const g = ctx.createLinearGradient(-sun.x * 2.4, -sun.y * 2.4, sun.x * 2.4, sun.y * 2.4);
  const amb = 0.16;
  g.addColorStop(0, rgb(mix(lo, mid, amb)));
  g.addColorStop(0.55, rgb(mix(lo, mid, amb + (1 - amb) * 0.55 * light)));
  g.addColorStop(1, rgb(mix(lo, hi, amb + (1 - amb) * light)));
  return g;
}

function drawShip(ctx, sh, px, light, sun, time) {
  const legs = sh.legs;
  const line = (x0, y0, x1, y1) => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const legColor = rgb(mix([30, 31, 33], [150, 146, 139], 0.2 + 0.6 * light));

  // Trens de pouso.
  for (const side of [-1, 1]) {
    const fx = side * lerp(1.95, 3.35, legs), fy = lerp(2.0, 4.2, legs);
    ctx.strokeStyle = legColor;
    ctx.lineWidth = 0.2;
    line(side * 1.5, 0.6, fx, fy - 0.12);
    ctx.lineWidth = 0.14;
    line(side * 1.35, 1.55, lerp(fx, side * 1.4, 0.45), lerp(fy, 1.55, 0.45));
    ctx.lineWidth = 0.2;
    line(fx - 0.42, fy - 0.04, fx + 0.42, fy - 0.04);
  }
  // Escada no trem direito.
  if (legs > 0.95) {
    ctx.strokeStyle = rgb(mix([40, 40, 42], [170, 166, 158], 0.15 + 0.6 * light));
    ctx.lineWidth = 0.06;
    const x0 = 1.7, y0 = 1.2, x1 = 2.75, y1 = 4.05;
    line(x0, y0, x1, y1);
    line(x0 + 0.32, y0 - 0.05, x1 + 0.32, y1 - 0.05);
    for (let t = 0.12; t < 1; t += 0.17) line(lerp(x0, x1, t), lerp(y0, y1, t), lerp(x0, x1, t) + 0.32, lerp(y0, y1, t) - 0.05);
  }

  // Sino do motor.
  ctx.fillStyle = rgb(mix([24, 24, 26], [110, 106, 100], 0.15 + 0.5 * light));
  ctx.beginPath();
  ctx.moveTo(-0.62, 1.65); ctx.lineTo(0.62, 1.65); ctx.lineTo(0.98, 2.62); ctx.lineTo(-0.98, 2.62); ctx.closePath();
  ctx.fill();

  // Chama: tênue, azulada, sem estourar a tela.
  if (sh.thrust > 0.01) {
    const t = sh.thrust;
    const len = (1.8 + 4.2 * t) * (1 + 0.05 * Math.sin(time * 41) + 0.035 * Math.sin(time * 73));
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    let g = ctx.createLinearGradient(0, 2.6, 0, 2.6 + len);
    g.addColorStop(0, `rgba(170,200,255,${0.55 * t})`);
    g.addColorStop(1, "rgba(120,160,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-0.9, 2.6); ctx.quadraticCurveTo(-0.55, 2.6 + len * 0.55, 0, 2.6 + len); ctx.quadraticCurveTo(0.55, 2.6 + len * 0.55, 0.9, 2.6);
    ctx.closePath(); ctx.fill();
    g = ctx.createLinearGradient(0, 2.6, 0, 2.6 + len * 0.5);
    g.addColorStop(0, `rgba(255,250,240,${0.85 * t})`);
    g.addColorStop(1, "rgba(255,240,220,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-0.45, 2.6); ctx.quadraticCurveTo(-0.2, 2.6 + len * 0.3, 0, 2.6 + len * 0.5); ctx.quadraticCurveTo(0.2, 2.6 + len * 0.3, 0.45, 2.6);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // Jatos de controle ao frear.
  if (sh.brake > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const bx = sh.brakeX, by = sh.brakeY;
    for (const [ox, oy] of [[-1.6, -2.2], [1.6, -2.2]]) {
      const g = ctx.createLinearGradient(ox, oy, ox + bx * 1.6, oy + by * 1.6);
      g.addColorStop(0, `rgba(235,240,250,${0.45 * sh.brake})`);
      g.addColorStop(1, "rgba(235,240,250,0)");
      ctx.strokeStyle = g;
      ctx.lineWidth = 0.35;
      line(ox, oy, ox + bx * 1.6, oy + by * 1.6);
    }
    ctx.restore();
  }

  // Casco com cabine e módulos laterais.
  const hull = new Path2D();
  hull.moveTo(0, -4.95);
  hull.bezierCurveTo(0.95, -4.95, 1.48, -3.95, 1.56, -2.6);
  hull.lineTo(1.95, -0.25);
  hull.lineTo(1.86, 1.3);
  hull.lineTo(1.45, 1.7);
  hull.lineTo(-1.45, 1.7);
  hull.lineTo(-1.86, 1.3);
  hull.lineTo(-1.95, -0.25);
  hull.lineTo(-1.56, -2.6);
  hull.bezierCurveTo(-1.48, -3.95, -0.95, -4.95, 0, -4.95);
  hull.closePath();
  const pods = new Path2D();
  for (const side of [-1, 1]) {
    pods.moveTo(side * 1.9, -0.55);
    pods.lineTo(side * 2.62, 0.35);
    pods.lineTo(side * 2.62, 1.15);
    pods.lineTo(side * 1.84, 1.2);
    pods.closePath();
  }
  ctx.fillStyle = hullFill(ctx, sun, light, HULL_DARK, [118, 115, 110], [196, 192, 184]);
  ctx.fill(pods);
  ctx.fillStyle = hullFill(ctx, sun, light);
  ctx.fill(hull);

  ctx.save();
  ctx.clip(hull);
  // Faixa sálvia da Astromelya.
  ctx.fillStyle = rgb(mix([30, 40, 36], [143, 179, 160], 0.25 + 0.65 * light));
  ctx.fillRect(-3, -1.55, 6, 0.42);
  // Painéis.
  ctx.strokeStyle = `rgba(20,20,22,${0.35})`;
  ctx.lineWidth = Math.max(0.035, 0.8 / px);
  line(-3, -2.6, 3, -2.6);
  line(-3, 0.55, 3, 0.55);
  // Sombra própria do lado oposto ao Sol.
  const g = ctx.createLinearGradient(sun.x * 2, sun.y * 2, -sun.x * 2, -sun.y * 2);
  g.addColorStop(0.5, "rgba(0,0,0,0)");
  g.addColorStop(1, "rgba(0,0,0,0.35)");
  ctx.fillStyle = g;
  ctx.fillRect(-3, -6, 6, 9);
  ctx.restore();

  // Escotilha.
  ctx.lineWidth = Math.max(0.04, 0.8 / px);
  ctx.strokeStyle = "rgba(20,20,22,0.55)";
  ctx.beginPath();
  ctx.roundRect(0.55, -0.45, 0.92, 1.45, 0.22);
  ctx.stroke();
  if (sh.hatch > 0.01) {
    ctx.fillStyle = `rgba(14,13,12,${sh.hatch})`;
    ctx.fill();
    ctx.fillStyle = `rgba(240,206,150,${0.28 * sh.hatch})`;
    ctx.fillRect(0.66, -0.3, 0.7, 1.2);
  }

  // Janela da cabine.
  const glass = new Path2D();
  glass.moveTo(-1.12, -3.35);
  glass.quadraticCurveTo(0, -4.25, 1.12, -3.35);
  glass.lineTo(1.2, -2.98);
  glass.quadraticCurveTo(0, -3.62, -1.2, -2.98);
  glass.closePath();
  ctx.fillStyle = "#0b0e11";
  ctx.fill(glass);
  ctx.fillStyle = "rgba(242,208,150,0.22)";
  ctx.fill(glass);
  ctx.strokeStyle = `rgba(255,255,255,${0.15 + 0.35 * light})`;
  ctx.lineWidth = Math.max(0.04, 0.7 / px);
  ctx.beginPath();
  ctx.moveTo(-0.7 * Math.sign(sun.x || 1), -3.78);
  ctx.quadraticCurveTo(0, -4.05, 0.7 * Math.sign(sun.x || 1), -3.78);
  ctx.stroke();

  // Luzes de posição e estroboscópio.
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const glow = (x, y, color, a, size) => {
    const rr = Math.max(size, 3.2 / px);
    const gg = ctx.createRadialGradient(x, y, 0, x, y, rr);
    gg.addColorStop(0, `rgba(${color},${a})`);
    gg.addColorStop(0.3, `rgba(${color},${a * 0.3})`);
    gg.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = gg;
    ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
  };
  glow(-2.62, 0.5, "255,70,60", 0.9, 0.55);
  glow(2.62, 0.5, "80,255,150", 0.85, 0.55);
  const strobe = (time % 1.6) < 0.07 ? 1 : 0;
  if (strobe) glow(0, -5.0, "255,255,255", 0.95, 0.8);
  ctx.restore();
}

// ---------- Astronauta ----------
// Unidades em metros, origem entre os pés, y para baixo; espelhado pela direção.
function drawAstronaut(ctx, a, light, sunSide, z) {
  const amb = 0.38;
  const suit = mix([70, 72, 78], [236, 234, 228], amb + (1 - amb) * light);
  const suitDark = mix([40, 41, 45], [176, 176, 172], amb + (1 - amb) * light);
  const pack = mix([45, 46, 50], [196, 193, 186], amb + (1 - amb) * light);
  const lw = Math.max(0.05, 1 / z);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const ph = a.phase;
  const moving = Math.min(1, Math.abs(a.vs) / 2.5);
  let swing = Math.sin(ph) * 0.55 * moving;
  let kneeA = Math.max(0, Math.sin(ph + 1.2)) * 0.7 * moving;
  let kneeB = Math.max(0, Math.sin(ph + 1.2 + Math.PI)) * 0.7 * moving;
  let thighA = swing, thighB = -swing;
  if (a.climb) { thighA = 0.5 * Math.sin(ph); thighB = -thighA; kneeA = 0.9; kneeB = 0.9; }
  else if (!a.onGround) { thighA = 0.55; thighB = -0.25; kneeA = 0.95; kneeB = 0.55; }
  const bob = a.onGround && !a.climb ? Math.abs(Math.cos(ph)) * 0.035 * moving : 0;
  const hipY = -0.84 + bob;
  const thigh = 0.43, shin = 0.42;

  const leg = (t, k, color) => {
    const kx = Math.sin(t) * thigh, ky = hipY + Math.cos(t) * thigh;
    const fx = kx + Math.sin(t - k) * shin, fy = ky + Math.cos(t - k) * shin;
    ctx.strokeStyle = rgb(color);
    ctx.lineWidth = 0.17;
    ctx.beginPath(); ctx.moveTo(0, hipY); ctx.lineTo(kx, ky); ctx.lineTo(fx, fy); ctx.stroke();
    ctx.fillStyle = rgb(mix(color, [20, 20, 22], 0.35));
    ctx.beginPath(); ctx.roundRect(fx - 0.1, fy - 0.07, 0.27, 0.12, 0.05); ctx.fill();
  };
  const arm = (t, color) => {
    const sx = 0.02, sy = -1.32 + bob;
    const ex = sx + Math.sin(t) * 0.3, ey = sy + Math.cos(t) * 0.3;
    const hx = ex + Math.sin(t + 0.5) * 0.28, hy = ey + Math.cos(t + 0.5) * 0.28;
    ctx.strokeStyle = rgb(color);
    ctx.lineWidth = 0.14;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.lineTo(hx, hy); ctx.stroke();
  };

  const armSwing = a.climb ? Math.PI * 0.85 + Math.sin(ph) * 0.3 : (!a.onGround ? 0.9 : -swing * 0.8);
  leg(thighB, kneeB, suitDark);
  arm(a.climb ? armSwing + 0.4 : -armSwing, suitDark);

  // Mochila.
  ctx.fillStyle = rgb(pack);
  ctx.beginPath(); ctx.roundRect(-0.45, -1.5 + bob, 0.3, 0.66, 0.06); ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.fillRect(-0.45, -1.2 + bob, 0.3, 0.05);

  // Tronco.
  const g = ctx.createLinearGradient(-0.25 * sunSide, 0, 0.25 * sunSide, 0);
  g.addColorStop(0, rgb(mix(suit, [20, 20, 24], 0.35)));
  g.addColorStop(1, rgb(suit));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.roundRect(-0.2, -1.45 + bob, 0.42, 0.68, 0.12); ctx.fill();
  leg(thighA, kneeA, suit);
  arm(armSwing, suit);

  // Capacete e viseira.
  const hy = -1.6 + bob;
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0.03, hy, 0.21, 0, TAU); ctx.fill();
  ctx.fillStyle = "#1d1b18";
  ctx.beginPath(); ctx.ellipse(0.12, hy + 0.01, 0.11, 0.13, 0, -Math.PI / 2, Math.PI / 2); ctx.fill();
  ctx.fillStyle = `rgba(214,170,98,${0.25 + 0.45 * light})`;
  ctx.beginPath(); ctx.ellipse(0.15, hy - 0.04, 0.035, 0.06, 0.3, 0, TAU); ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.25)";
  ctx.lineWidth = lw;
  ctx.beginPath(); ctx.arc(0.03, hy, 0.21, 0, TAU); ctx.stroke();
}
