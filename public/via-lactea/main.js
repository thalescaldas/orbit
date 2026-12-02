// Via Láctea · protótipo lunar da Astromelya.
// Estados explícitos: voo → descida → pouso → desembarque → caminhada →
// embarque → a bordo → decolagem → voo. Uma pressão de tecla por etapa.

import {
  L, SITE, SHIP, CRATER, RIM_S, RIM_H, G_MOON,
  clamp, lerp, smoothstep, wrap, damp, terrain,
} from "./world.js";
import { createInput } from "./input.js";
import { createRenderer } from "./render.js";
import { createAudio } from "./audio.js";

const canvas = document.getElementById("scene");
const renderer = createRenderer(canvas);
const input = createInput(window);
const audio = createAudio();

const ui = {
  prompt: document.getElementById("prompt"),
  promptTitle: document.getElementById("prompt-title"),
  promptNote: document.getElementById("prompt-note"),
  hint: document.getElementById("hint"),
  telemetry: document.getElementById("telemetry"),
  place: document.getElementById("place"),
};

// Ajustes de sensação.
const FLIGHT = { turn: 2.3, turnResponse: 5, accel: 34, brake: 70, drag: 0.035, floor: 140, ceiling: 1500 };
const WALK = { speed: 4.1, accelGround: 30, accelAir: 5, jump: 2.65, maxSlope: 1.5 };
const DESCENT_RANGE = 650;
const LADDER = { hatchX: 1.0, hatchY: 1.0, topX: 1.85, topY: 1.2, baseX: SHIP.hatchX, baseY: SHIP.com };
const WALK_BOUNDS = [-62, CRATER.offset + CRATER.r + 30];

const startS = SITE + 1250;
const game = {
  state: "flight",
  stateTime: 0,
  time: 0,
  site: SITE,
  ship: {
    s: startS, a: terrain(startS) + SHIP.com + 1050, vs: -55, va: 0,
    ang: -Math.PI / 2, angVel: 0, thrust: 0, legs: 0, hatch: 0,
    brake: 0, brakeX: 0, brakeY: -1, visible: true,
  },
  astro: {
    s: 0, a: 0, vs: 0, va: 0, facing: 1, phase: 0, onGround: true, visible: false,
    alpha: 1, climb: false, coyote: 0, jumpBuffer: 0, stepPhase: 0, lookout: 0,
  },
  cam: { s: startS, a: 0, V: 3000 },
  look: 0,
  overlook: 0,
  particles: [],
  hints: { flight: 0, walk: -1, lookout: -1 },
  landings: 0,
  place: 0,
};

// ---------- Estados ----------
const enter = (state) => {
  game.state = state;
  game.stateTime = 0;
  input.flush();
  const { ship, astro } = game;
  if (state === "descent") {
    game.site = ship.s + wrap(SITE - ship.s);
    hideHint("flight");
  }
  if (state === "landed") {
    ship.vs = ship.va = 0;
    ship.s = game.site;
    ship.a = terrain(game.site) + SHIP.com;
    game.landings++;
    audio.touchdown();
    dustBurst(ship.s, 70, 14);
  }
  if (state === "disembark") audio.hatch();
  if (state === "walk") {
    astro.onGround = true;
    astro.climb = false;
    astro.alpha = 1;
    astro.facing = 1;
    astro.vs = astro.va = 0;
    if (game.hints.walk < 0) { game.hints.walk = 0; showHint("walk"); }
  }
  if (state === "board") audio.hatch();
  if (state === "takeoff") ship.hatch = 0;
};

function shipLocal(x, y) {
  return { s: game.ship.s + x, a: game.ship.a - y };
}

function update(dt) {
  game.time += dt;
  game.stateTime += dt;
  const { ship, astro } = game;
  const act = input.pressed("act");

  if (input.pressed("mute")) {
    const muted = audio.toggle();
    flash(muted ? "Som desligado" : "Som ligado");
  }

  switch (game.state) {
    case "flight": {
      updateFlight(dt);
      const d = Math.abs(wrap(SITE - ship.s));
      const hc = clearance();
      game.inRange = d < DESCENT_RANGE && hc < 1400;
      if (game.inRange && act) enter("descent");
      break;
    }
    case "descent":
      updateDescent(dt);
      break;
    case "landed":
      ship.ang += (0 - ship.ang) * damp(6, dt);
      ship.thrust += (0 - ship.thrust) * damp(5, dt);
      if (game.stateTime > 0.7 && act) enter("disembark");
      break;
    case "disembark":
      updateDisembark(dt);
      break;
    case "walk": {
      updateWalk(dt);
      ship.hatch += (0 - ship.hatch) * damp(1.5, dt);
      if (nearHatch() && act) enter("board");
      break;
    }
    case "board":
      updateBoard(dt);
      break;
    case "boarded":
      if (game.stateTime > 0.3 && act) enter("takeoff");
      break;
    case "takeoff":
      updateTakeoff(dt);
      break;
  }

  updateParticles(dt);
  updateCamera(dt);
  updateUi(dt);
  audio.thrust(game.state === "walk" || game.state === "disembark" || game.state === "board" ? 0 : ship.thrust);
  input.flush();
}

// ---------- Nave ----------
function clearance() {
  return game.ship.a - SHIP.com - terrain(game.ship.s);
}

function updateFlight(dt) {
  const ship = game.ship;
  const turn = input.axis("left", "right");
  ship.angVel += (turn * FLIGHT.turn - ship.angVel) * damp(FLIGHT.turnResponse, dt);
  ship.ang += ship.angVel * dt;
  ship.ang = Math.atan2(Math.sin(ship.ang), Math.cos(ship.ang));

  const thrusting = input.down("up");
  ship.thrust += ((thrusting ? 1 : 0) - ship.thrust) * damp(thrusting ? 3.2 : 5, dt);
  const acc = FLIGHT.accel * ship.thrust;
  ship.vs += Math.sin(ship.ang) * acc * dt;
  ship.va += Math.cos(ship.ang) * acc * dt;

  const braking = input.down("down");
  ship.brake += ((braking ? 1 : 0) - ship.brake) * damp(9, dt);
  let speed = Math.hypot(ship.vs, ship.va);
  if (braking && speed > 0) {
    const next = Math.max(0, speed - FLIGHT.brake * dt);
    // Jatos saem no sentido do movimento, no referencial da nave.
    const c = Math.cos(-ship.ang), sn = Math.sin(-ship.ang);
    const vx = ship.vs / speed, vy = -ship.va / speed;
    ship.brakeX = vx * c - vy * sn;
    ship.brakeY = vx * sn + vy * c;
    ship.vs *= next / speed;
    ship.va *= next / speed;
    speed = next;
  }
  const drag = FLIGHT.drag + (speed > 260 ? (speed - 260) * 0.01 : 0);
  ship.vs *= Math.exp(-drag * dt);
  ship.va *= Math.exp(-drag * dt);

  // Limites suaves: nem rasante demais, nem longe demais da Lua.
  const hc = clearance();
  if (hc < FLIGHT.floor) {
    const k = 1 - hc / FLIGHT.floor;
    ship.va += (FLIGHT.floor - hc) * 1.4 * dt;
    if (ship.va < 0) ship.va *= Math.exp(-4 * k * dt);
  }
  if (hc > FLIGHT.ceiling) ship.va -= (hc - FLIGHT.ceiling) * 0.6 * dt;

  ship.s += ship.vs * dt;
  ship.a += ship.va * dt;
  ship.legs += (0 - ship.legs) * damp(1.5, dt);
}

function updateDescent(dt) {
  const ship = game.ship;
  const dx = game.site - ship.s;
  const hc = clearance();
  const glide = Math.abs(dx) * 0.9;
  const vsDes = clamp(dx * 0.6, -120, 120);
  let vaDes = -clamp((hc - glide) * 0.7, -15, 100);
  if (Math.abs(dx) < 2.5) vaDes = Math.min(vaDes, -1.1);
  const accMax = lerp(5, 30, smoothstep(20, 300, hc));
  let ax = (vsDes - ship.vs) * 1.6, ay = (vaDes - ship.va) * 1.6;
  const m = Math.hypot(ax, ay);
  if (m > accMax) { ax *= accMax / m; ay *= accMax / m; }
  ship.vs += ax * dt;
  ship.va += ay * dt;
  ship.s += ship.vs * dt;
  ship.a += ship.va * dt;

  // A nave se inclina para o vetor de empuxo e fica de pé no final.
  const ty = ay + G_MOON;
  let target = clamp(Math.atan2(ax, ty), -1.1, 1.1) * smoothstep(6, 40, hc);
  const diff = Math.atan2(Math.sin(target - ship.ang), Math.cos(target - ship.ang));
  ship.ang += clamp(diff * damp(3, dt), -1.8 * dt, 1.8 * dt);
  ship.thrust += (clamp(Math.hypot(ax, ty) / 12, 0.18, 1) - ship.thrust) * damp(4, dt);
  ship.brake += (0 - ship.brake) * damp(6, dt);
  if (hc < 160) ship.legs += (1 - ship.legs) * damp(1.4, dt);

  if (hc < 24 && ship.thrust > 0.1) spawnDust(dt, ship.s, hc, ship.thrust);
  if (hc <= 0.03) {
    ship.legs = 1;
    enter("landed");
  }
}

function updateTakeoff(dt) {
  const ship = game.ship;
  const t = game.stateTime;
  const hc = clearance();
  if (t < 0.9) {
    ship.thrust += (0.55 - ship.thrust) * damp(3, dt);
  } else {
    const pitch = smoothstep(30, 240, hc) * 0.95;
    const diff = Math.atan2(Math.sin(pitch - ship.ang), Math.cos(pitch - ship.ang));
    ship.ang += clamp(diff * damp(2, dt), -1.2 * dt, 1.2 * dt);
    const acc = 9 + 21 * smoothstep(20, 220, hc);
    ship.thrust += (lerp(0.6, 1, smoothstep(0, 200, hc)) - ship.thrust) * damp(3, dt);
    ship.vs += Math.sin(ship.ang) * acc * dt;
    ship.va += Math.cos(ship.ang) * acc * dt;
    ship.s += ship.vs * dt;
    ship.a += ship.va * dt;
    if (hc > 12) ship.legs += (0 - ship.legs) * damp(1.2, dt);
  }
  if (hc < 24) spawnDust(dt, ship.s, Math.max(hc, 0), ship.thrust);
  if (hc > 320) enter("flight");
}

// ---------- Astronauta ----------
function nearHatch() {
  const a = game.astro;
  return a.onGround && Math.abs(a.s - (game.site + LADDER.baseX)) < 2.4;
}

function updateDisembark(dt) {
  const { ship, astro } = game;
  const t = game.stateTime;
  ship.hatch = smoothstep(0, 0.45, t);
  astro.visible = t > 0.45;
  astro.climb = true;
  astro.facing = -1;
  astro.onGround = true;
  if (t < 0.8) {
    const k = smoothstep(0.45, 0.8, t);
    const p = shipLocal(lerp(LADDER.hatchX, LADDER.topX, k), lerp(LADDER.hatchY, LADDER.topY, k));
    astro.alpha = k;
    astro.s = p.s; astro.a = p.a;
  } else {
    const k = clamp((t - 0.8) / 1.2, 0, 1);
    const p = shipLocal(lerp(LADDER.topX, LADDER.baseX, k), lerp(LADDER.topY, LADDER.baseY, k));
    astro.s = p.s; astro.a = p.a;
    astro.alpha = 1;
    astro.phase += dt * 7;
  }
  astro.vs = 0;
  if (t >= 2.0) {
    astro.a = terrain(astro.s);
    dustBurst(astro.s, 6, 1.2);
    audio.land();
    enter("walk");
  }
}

function updateBoard(dt) {
  const { ship, astro } = game;
  const t = game.stateTime;
  const baseS = game.site + LADDER.baseX;
  if (!game.boardStart) game.boardStart = { s: astro.s };
  // Primeiro alinha com a escada, depois sobe.
  const walkTime = Math.min(0.9, Math.abs(game.boardStart.s - baseS) / 2.6);
  if (t < walkTime) {
    const k = smoothstep(0, walkTime, t);
    astro.s = lerp(game.boardStart.s, baseS, k);
    astro.a = terrain(astro.s);
    astro.vs = (baseS - game.boardStart.s) / Math.max(walkTime, 0.01);
    astro.facing = Math.sign(baseS - game.boardStart.s) || -1;
    astro.phase += Math.abs(astro.vs) * dt * 2.6;
    astro.onGround = true;
    astro.climb = false;
  } else {
    const c = t - walkTime;
    astro.vs = 0;
    astro.climb = true;
    astro.facing = -1;
    ship.hatch = smoothstep(0, 0.35, c);
    if (c < 1.1) {
      const k = c / 1.1;
      const p = shipLocal(lerp(LADDER.baseX, LADDER.topX, k), lerp(LADDER.baseY, LADDER.topY, k));
      astro.s = p.s; astro.a = p.a;
      astro.phase += dt * 7;
    } else {
      const k = smoothstep(1.1, 1.45, c);
      const p = shipLocal(lerp(LADDER.topX, LADDER.hatchX, k), lerp(LADDER.topY, LADDER.hatchY, k));
      astro.s = p.s; astro.a = p.a;
      astro.alpha = 1 - k;
      if (c > 1.45) {
        astro.visible = false;
        ship.hatch = 1 - smoothstep(1.45, 1.9, c);
      }
      if (c > 1.95) {
        game.boardStart = null;
        ship.hatch = 0;
        enter("boarded");
      }
    }
  }
}

function updateWalk(dt) {
  const a = game.astro;
  const dir = input.axis("left", "right");
  if (dir) a.facing = dir;
  const target = dir * WALK.speed;
  const accel = a.onGround ? WALK.accelGround : WALK.accelAir;
  a.vs += clamp(target - a.vs, -accel * dt, accel * dt);

  if (input.pressed("jump")) a.jumpBuffer = 0.15;
  a.jumpBuffer -= dt;
  a.coyote = a.onGround ? 0.1 : a.coyote - dt;
  if (a.jumpBuffer > 0 && a.coyote > 0) {
    a.va = WALK.jump;
    a.onGround = false;
    a.coyote = 0;
    a.jumpBuffer = 0;
    dustBurst(a.s, 4, 0.8);
  }

  const lo = game.site + WALK_BOUNDS[0], hi = game.site + WALK_BOUNDS[1];
  const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    let ns = a.s + a.vs * h;
    if (ns < lo || ns > hi) { ns = clamp(ns, lo, hi); a.vs = 0; }
    const g1 = terrain(ns);
    if (a.onGround) {
      const run = ns - a.s;
      const rise = g1 - terrain(a.s);
      if (run !== 0 && rise / Math.abs(run) > WALK.maxSlope) {
        a.vs = 0;
      } else {
        a.s = ns;
        if (g1 < a.a - 0.45) a.onGround = false;
        else a.a = g1;
      }
    } else if (a.a < g1) {
      if (g1 - a.a < 0.25) { a.s = ns; a.a = g1; }
      else a.vs = 0;
    } else {
      a.s = ns;
    }
    if (!a.onGround) {
      a.va -= G_MOON * h;
      a.a += a.va * h;
      const g = terrain(a.s);
      if (a.a <= g) {
        if (a.va < -1.2) { dustBurst(a.s, 10, 1.4); audio.land(); }
        a.a = g;
        a.va = 0;
        a.onGround = true;
      }
    }
  }

  if (a.onGround) {
    const before = Math.floor(a.phase / Math.PI);
    a.phase += Math.abs(a.vs) * dt * 2.6;
    if (Math.floor(a.phase / Math.PI) !== before && Math.abs(a.vs) > 0.6) {
      audio.step();
      dustBurst(a.s - a.facing * 0.1, 2, 0.5);
    }
  }
}

// ---------- Poeira ----------
function spawnDust(dt, s, hc, thrust) {
  const rate = 110 * thrust * (1 - hc / 24);
  let count = rate * dt;
  while (count > 0) {
    if (Math.random() > count) break;
    count -= 1;
    const side = Math.random() < 0.5 ? -1 : 1;
    const x = s + side * Math.random() * 1.5;
    const power = 1 - hc / 30;
    addParticle(x, terrain(x) + 0.05, side * (5 + Math.random() * 13) * power, 0.2 + Math.random() * 1.8 * power, 1.8 + Math.random() * 2.2, 0.025 + Math.random() * 0.06, 0.2);
  }
}

function dustBurst(s, count, power) {
  for (let i = 0; i < count; i++) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const x = s + side * Math.random() * 0.4 * power;
    addParticle(x, terrain(x) + 0.03, side * (0.5 + Math.random()) * power, (0.2 + Math.random() * 0.8) * Math.sqrt(power), 1 + Math.random() * 1.5, 0.02 + Math.random() * 0.04, 0.24);
  }
}

function addParticle(s, a, vs, va, life, size, alpha) {
  if (game.particles.length > 460) game.particles.shift();
  game.particles.push({ s, a, vs, va, life, max: life, size, alpha, settled: false, lit: true });
}

function updateParticles(dt) {
  const ps = game.particles;
  for (let i = ps.length - 1; i >= 0; i--) {
    const p = ps[i];
    if (!p.settled) {
      p.va -= G_MOON * dt;
      p.s += p.vs * dt;
      p.a += p.va * dt;
      const g = terrain(p.s);
      if (p.a <= g) { p.a = g; p.settled = true; }
    }
    p.life -= dt * (p.settled ? 2.5 : 1);
    if (p.life <= 0) ps.splice(i, 1);
  }
}

// ---------- Câmera ----------
function shipTarget() {
  const { ship } = game;
  const gLow = terrain(ship.s, 250);
  const gFull = terrain(ship.s);
  const w = smoothstep(120, 500, ship.a - SHIP.com - gLow);
  const gRef = lerp(gFull, gLow, w);
  const hc = Math.max(0, ship.a - SHIP.com - gRef);
  const V = 28 + 3.4 * hc;
  const gFrac = lerp(0.7, 0.62, smoothstep(40, 700, hc));
  const { W, H } = renderer.size;
  const halfW = V * Math.max(1, W / H) * 0.22;
  const look = clamp(ship.vs * 0.8, -halfW, halfW) * smoothstep(10, 120, hc);
  return { s: ship.s + look, a: gRef + (gFrac - 0.5) * V, V };
}

function walkTarget(dt) {
  const { astro } = game;
  game.look += (astro.facing * 3.5 - game.look) * damp(1.3, dt);
  const V = 32;
  const g = terrain(astro.s);
  const near = { s: astro.s + game.look, a: g + 0.19 * V, V };
  const ov = game.overlook;
  if (ov <= 0.001) return near;
  const e = ov * ov * (3 - 2 * ov);
  const far = { s: game.site + CRATER.offset - 2, a: RIM_H + 3.5, V: 56 };
  return { s: lerp(near.s, far.s, e), a: lerp(near.a, far.a, e), V: Math.exp(lerp(Math.log(near.V), Math.log(far.V), e)), slow: true };
}

function updateCamera(dt) {
  const { cam, astro, state } = game;
  const rel = astro.s - game.site;
  const atRim = astro.visible && state === "walk" && rel > RIM_S - 10 && rel < WALK_BOUNDS[1] + 1;
  game.overlook += ((atRim ? 1 : 0) - game.overlook) * damp(atRim ? 0.75 : 1.1, dt);

  let t;
  if (state === "walk") t = walkTarget(dt);
  else if (state === "disembark") {
    const w = walkTarget(dt);
    const sT = shipTarget();
    const k = smoothstep(0.3, 2.0, game.stateTime);
    t = { s: lerp(sT.s, w.s, k), a: lerp(sT.a, w.a, k), V: lerp(sT.V, w.V, k) };
  } else if (state === "board") {
    const w = walkTarget(dt);
    const sT = shipTarget();
    const k = smoothstep(0.4, 2.2, game.stateTime);
    t = { s: lerp(w.s, sT.s, k), a: lerp(w.a, sT.a, k), V: lerp(w.V, sT.V, k) };
  } else t = shipTarget();

  const kPos = t.slow ? lerp(3, 1.2, game.overlook) : state === "flight" ? 3.5 : 3;
  const kV = t.slow ? lerp(2.5, 0.9, game.overlook) : 2.4;
  if (!game.camReady) {
    cam.s = t.s; cam.a = t.a; cam.V = t.V; game.camReady = true;
  }
  cam.s += (t.s - cam.s) * damp(kPos, dt);
  cam.a += (t.a - cam.a) * damp(kPos, dt);
  cam.V = Math.exp(Math.log(cam.V) + (Math.log(t.V) - Math.log(cam.V)) * damp(kV, dt));
}

// ---------- Interface ----------
let promptKey = "";
function setPrompt(key, title, note) {
  if (key === promptKey) return;
  promptKey = key;
  if (!key) { ui.prompt.classList.remove("on"); return; }
  ui.promptTitle.textContent = title;
  ui.promptNote.textContent = note || "";
  ui.promptNote.hidden = !note;
  ui.prompt.classList.add("on");
}

const HINTS = {
  flight: "<span><kbd>A</kbd><kbd>D</kbd> girar</span><span><kbd>W</kbd> impulso</span><span><kbd>S</kbd> frear</span><span><kbd>M</kbd> som</span>",
  walk: "<span><kbd>A</kbd><kbd>D</kbd> andar</span><span><kbd>Espaço</kbd> saltar</span>",
  lookout: "<span>Fique o quanto quiser. A nave espera na zona de pouso.</span>",
};
let hintKey = "";
function showHint(key) {
  hintKey = key;
  ui.hint.innerHTML = HINTS[key];
  ui.hint.classList.add("on");
}
function hideHint(key) {
  if (hintKey === key) ui.hint.classList.remove("on");
}

let flashTimer = 0;
function flash(text) {
  ui.place.textContent = text;
  ui.place.classList.add("on");
  flashTimer = 1.6;
}

function updateUi(dt) {
  const { state, ship, astro } = game;
  if (state === "flight" && game.inRange) setPrompt("descent", "Iniciar descida assistida", "Você escolhe o momento. A nave conduz o pouso até a zona marcada.");
  else if (state === "landed" && game.stateTime > 0.7) setPrompt("disembark", "Desembarcar");
  else if (state === "walk" && nearHatch()) setPrompt("board", "Embarcar");
  else if (state === "boarded" && game.stateTime > 0.3) setPrompt("takeoff", "Decolar", "Decolagem assistida até a órbita baixa.");
  else setPrompt("");

  // Dicas de controle: discretas, somem sozinhas.
  game.hints.flight += dt;
  if (game.hints.flight > 14) hideHint("flight");
  if (state === "walk" && game.hints.walk >= 0) {
    game.hints.walk += dt;
    if (game.hints.walk > 10) hideHint("walk");
  }
  if (game.overlook > 0.85 && state === "walk") {
    astro.lookout += dt;
    if (astro.lookout > 1 && !game.placeShown) {
      game.placeShown = true;
      ui.place.textContent = "Borda da cratera · Terra no horizonte";
      ui.place.classList.add("on");
      flashTimer = 5;
    }
    if (astro.lookout > 7 && game.hints.lookout < 0) { game.hints.lookout = 0; showHint("lookout"); }
  } else if (game.overlook < 0.2) {
    astro.lookout = 0;
    game.placeShown = false;
    if (game.hints.lookout >= 0) { hideHint("lookout"); game.hints.lookout = -1; }
  }
  if (flashTimer > 0) {
    flashTimer -= dt;
    if (flashTimer <= 0) ui.place.classList.remove("on");
  }

  const flying = state === "flight" || state === "descent" || state === "takeoff";
  if (flying) {
    const hc = Math.max(0, clearance());
    const v = Math.hypot(ship.vs, ship.va);
    const text = `ALT ${Math.round(hc).toLocaleString("pt-BR")} m · VEL ${Math.round(v)} m/s`;
    if (ui.telemetry.textContent !== text) ui.telemetry.textContent = text;
  }
  ui.telemetry.classList.toggle("on", flying);
}

// ---------- Laço ----------
input.onKey(() => audio.start());
window.addEventListener("pointerdown", () => audio.start());
window.addEventListener("resize", () => renderer.resize());
renderer.resize();
showHint("flight");

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  update(dt);
  const st = game.state;
  const padMarker = (st === "flight" || st === "descent") ? smoothstep(160, 420, game.cam.V) : 0;
  renderer.draw({
    time: game.time,
    cam: game.cam,
    site: SITE + Math.round((game.cam.s - SITE) / L) * L,
    ship: game.ship,
    astro: game.astro,
    particles: game.particles,
    padMarker,
    padHint: st === "flight",
    inRange: game.inRange && st === "flight",
  });
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Leitura para testes automatizados (somente leitura em uso normal).
window.__viaLactea = game;
