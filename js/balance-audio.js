// Head Balance: every sound is synthesized with WebAudio (no audio files).
window.HB = window.HB || {};
HB.sfx = (() => {
  let ac = null, out = null, comp = null, noiseBuf = null, dest = null, muted = false;
  const VOL = 0.7;

  function init() {
    try {
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ac = new AC();
        comp = ac.createDynamicsCompressor();
        comp.threshold.value = -16; comp.ratio.value = 4;
        out = ac.createGain(); out.gain.value = muted ? 0 : VOL;
        out.connect(comp); comp.connect(ac.destination);
        noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (ac.state === 'suspended') ac.resume().catch(() => {});
    } catch (e) { ac = null; }
  }
  const ok = () => ac && !muted && ac.state !== 'closed';

  function env(g, t0, a, peak, dur) {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  }

  function tone(f, dur, o = {}) {
    if (!ok()) return;
    const t0 = ac.currentTime + (o.delay || 0);
    const osc = ac.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(f, t0);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t0 + (o.slide || dur));
    const g = ac.createGain();
    env(g, t0, o.a || 0.005, o.vol || 0.2, dur);
    let node = osc;
    if (o.lp) { const f2 = ac.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = o.lp; osc.connect(f2); node = f2; }
    node.connect(g); g.connect(out);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  function noise(dur, o = {}) {
    if (!ok()) return;
    const t0 = ac.currentTime + (o.delay || 0);
    const src = ac.createBufferSource();
    src.buffer = noiseBuf; src.loop = true;
    const f = ac.createBiquadFilter();
    f.type = o.type || 'lowpass';
    f.frequency.setValueAtTime(o.f || 1000, t0);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t0 + dur);
    f.Q.value = o.q || 0.7;
    const g = ac.createGain();
    env(g, t0, o.a || 0.003, o.vol || 0.25, dur);
    src.connect(f); f.connect(g); g.connect(out);
    src.start(t0, Math.random() * 0.8); src.stop(t0 + dur + 0.05);
  }

  function meow(v = 1) {
    if (!ok()) return;
    const t0 = ac.currentTime;
    const osc = ac.createOscillator(); osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(480, t0);
    osc.frequency.linearRampToValueAtTime(820, t0 + 0.12);
    osc.frequency.exponentialRampToValueAtTime(430, t0 + 0.42);
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 3;
    bp.frequency.setValueAtTime(900, t0); bp.frequency.linearRampToValueAtTime(1600, t0 + 0.14); bp.frequency.linearRampToValueAtTime(800, t0 + 0.42);
    const g = ac.createGain(); env(g, t0, 0.04, 0.22 * v, 0.45);
    osc.connect(bp); bp.connect(g); g.connect(out);
    osc.start(t0); osc.stop(t0 + 0.5);
  }

  const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
  const api = {
    init,
    get muted() { return muted; },
    // Stop the audio thread while Balance is off screen (init() wakes it again).
    suspend() { try { if (ac && ac.state === 'running') ac.suspend().catch(() => {}); } catch (e) { /* ignore */ } },
    setMuted(m) { muted = !!m; if (out) out.gain.value = muted ? 0 : VOL; },
    stream() {
      try {
        if (!ac) return null;
        if (!dest) { dest = ac.createMediaStreamDestination(); comp.connect(dest); }
        return dest.stream;
      } catch (e) { return null; }
    },
    land(kind, speed) {
      const v = Math.min(1, Math.max(0.18, speed / 8));
      switch (kind) {
        case 'paper': noise(0.07, { type: 'bandpass', f: 1700, q: 0.9, vol: 0.3 * v }); tone(170, 0.09, { to: 90, vol: 0.22 * v }); break;
        case 'clink': tone(1500, 0.14, { type: 'triangle', vol: 0.12 * v }); tone(2250, 0.09, { type: 'triangle', vol: 0.07 * v }); tone(140, 0.08, { to: 80, vol: 0.18 * v }); break;
        case 'squish': noise(0.14, { f: 600, to: 180, vol: 0.32 * v }); tone(130, 0.12, { to: 70, vol: 0.2 * v }); break;
        case 'slap': noise(0.06, { type: 'highpass', f: 1400, vol: 0.4 * v }); tone(320, 0.07, { to: 120, vol: 0.15 * v }); break;
        case 'boing': tone(200, 0.32, { to: 560, slide: 0.1, vol: 0.28 * v }); tone(560, 0.3, { to: 170, delay: 0.1, vol: 0.18 * v }); break;
        case 'clang':
          [1, 2.76, 5.4].forEach((m, i) => tone(430 * m, 0.55 - i * 0.15, { type: 'triangle', vol: (0.16 - i * 0.04) * v }));
          tone(75, 0.25, { to: 40, vol: 0.5 * v }); break;
        case 'thunk': tone(150, 0.18, { to: 85, vol: 0.4 * v }); noise(0.05, { f: 700, vol: 0.2 * v }); break;
        case 'meow': tone(140, 0.1, { to: 80, vol: 0.2 * v }); meow(0.8); break;
        default: tone(120, 0.12, { to: 60, vol: 0.35 * v }); noise(0.08, { f: 900, vol: 0.22 * v });
      }
    },
    ding(n) {
      const f = 523.25 * Math.pow(2, SCALE[n % SCALE.length] / 12) * (n >= SCALE.length ? 1 : 1);
      tone(f, 0.28, { type: 'triangle', vol: 0.17 });
      tone(f * 2, 0.16, { delay: 0.04, vol: 0.06 });
    },
    crash() {
      noise(0.5, { type: 'bandpass', f: 2600, to: 380, q: 0.6, vol: 0.45 });
      tone(95, 0.3, { to: 38, vol: 0.5 });
      for (let i = 0; i < 6; i++) tone(2000 + Math.random() * 2600, 0.12, { type: 'triangle', vol: 0.05, delay: Math.random() * 0.25 });
    },
    meow,
    whoosh(dur = 1.4) { noise(dur, { type: 'bandpass', f: 260, to: 1400, q: 1.4, vol: 0.22, a: 0.35 }); },
    tick() { tone(1150, 0.04, { type: 'square', vol: 0.045 }); },
    pop() { tone(520, 0.07, { to: 900, vol: 0.07 }); },
    beep(hi) { tone(hi ? 880 : 440, hi ? 0.3 : 0.13, { type: 'square', vol: 0.07, lp: 2400 }); },
    save() { tone(660, 0.1, { type: 'triangle', vol: 0.14 }); tone(990, 0.18, { type: 'triangle', vol: 0.14, delay: 0.08 }); },
    unlock() { tone(784, 0.12, { type: 'triangle', vol: 0.15 }); tone(1175, 0.22, { type: 'triangle', vol: 0.15, delay: 0.1 }); },
    best() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.22, { type: 'triangle', vol: 0.14, delay: i * 0.08 })); },
    over() {
      [[392, 0], [370, 0.24], [349, 0.48], [294, 0.72]].forEach(([f, d], i) =>
        tone(f, i === 3 ? 0.7 : 0.22, { type: 'sawtooth', vol: 0.09, delay: d, lp: 1400, to: f * 0.97 }));
    },
    click() { tone(700, 0.04, { type: 'triangle', vol: 0.08 }); }
  };
  return api;
})();
