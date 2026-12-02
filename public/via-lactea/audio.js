// Som opcional: propulsor, passos abafados e contato com o solo.
// Sem vento na superfície. O jogo funciona igual em silêncio.

export function createAudio() {
  let ctx = null;
  let master = null;
  let thrustGain = null;
  let thrustFilter = null;
  let noise = null;
  let muted = false;

  function start() {
    if (ctx) { if (ctx.state === "suspended") ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    master.connect(ctx.destination);

    // Ruído marrom em laço para o propulsor e para os impactos.
    const length = ctx.sampleRate * 2;
    noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = noise.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = last * 3.2;
    }
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    thrustFilter = ctx.createBiquadFilter();
    thrustFilter.type = "lowpass";
    thrustFilter.frequency.value = 300;
    thrustGain = ctx.createGain();
    thrustGain.gain.value = 0;
    src.connect(thrustFilter).connect(thrustGain).connect(master);
    src.start();
  }

  function burst({ freq = 200, gain = 0.2, decay = 0.12, tone = 0 }) {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    src.connect(filter).connect(g).connect(master);
    src.start(t, Math.random() * 1.5, decay + 0.05);
    if (tone) {
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.frequency.setValueAtTime(tone, t);
      osc.frequency.exponentialRampToValueAtTime(tone * 0.6, t + decay * 2);
      og.gain.setValueAtTime(gain * 0.9, t);
      og.gain.exponentialRampToValueAtTime(0.0001, t + decay * 2);
      osc.connect(og).connect(master);
      osc.start(t);
      osc.stop(t + decay * 2 + 0.05);
    }
  }

  return {
    start,
    get muted() { return muted; },
    toggle() {
      muted = !muted;
      if (master) master.gain.setTargetAtTime(muted ? 0 : 0.8, ctx.currentTime, 0.05);
      return muted;
    },
    thrust(level) {
      if (!ctx) return;
      const t = ctx.currentTime;
      thrustGain.gain.setTargetAtTime(level * 0.32, t, 0.08);
      thrustFilter.frequency.setTargetAtTime(220 + level * 520, t, 0.1);
    },
    step() { burst({ freq: 180 + Math.random() * 60, gain: 0.16, decay: 0.09 }); },
    land() { burst({ freq: 240, gain: 0.22, decay: 0.16 }); },
    touchdown() { burst({ freq: 160, gain: 0.5, decay: 0.45, tone: 58 }); },
    hatch() { burst({ freq: 900, gain: 0.05, decay: 0.2, tone: 220 }); },
  };
}
