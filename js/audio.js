/* Tippy Tower - every sound is synthesized with WebAudio (no audio files). */
(function () {
  'use strict';
  const TT = (window.TT = window.TT || {});
  let ac = null, master = null, noiseBuf = null, muted = false;
  let lastThud = 0, lastCreak = 0;
  const VOL = 0.8;

  function live() {
    return ac && !muted && ac.state === 'running';
  }

  // One enveloped oscillator. f1 = end frequency for a pitch slide (optional).
  function tone(type, f0, f1, t0, dur, vol, dest) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(dest || master);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  // A burst of filtered white noise.
  function noise(t0, dur, vol, ftype, freq, q) {
    const s = ac.createBufferSource();
    s.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = ftype;
    f.frequency.value = freq;
    f.Q.value = q || 1;
    const g = ac.createGain();
    g.gain.setValueAtTime(Math.max(0.0002, vol), t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f);
    f.connect(g);
    g.connect(master);
    s.start(t0, Math.random() * 0.5);
    s.stop(t0 + dur + 0.05);
  }

  const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28];
  const note = (base, semi) => base * Math.pow(2, semi / 12);

  TT.audio = {
    // Must be called from a user gesture (tap / click).
    init() {
      if (ac) {
        if (ac.state === 'suspended') ac.resume().catch(() => {});
        return;
      }
      try {
        const C = window.AudioContext || window.webkitAudioContext;
        if (!C) return;
        ac = new C();
        master = ac.createGain();
        master.gain.value = muted ? 0 : VOL;
        const comp = ac.createDynamicsCompressor();
        comp.threshold.value = -12;
        comp.ratio.value = 4;
        master.connect(comp);
        comp.connect(ac.destination);
        const len = ac.sampleRate;
        noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        if (ac.state === 'suspended') ac.resume().catch(() => {});
      } catch (e) {
        ac = null;
      }
    },
    setMuted(m) {
      muted = !!m;
      if (master && ac) master.gain.setTargetAtTime(muted ? 0 : VOL, ac.currentTime, 0.02);
    },
    suspend() {
      if (ac && ac.state === 'running') ac.suspend().catch(() => {});
    },

    // Block landing. v: 0..1 impact strength, size: rough block size in metres.
    thud(v, size) {
      if (!live()) return;
      const t = ac.currentTime;
      if (t - lastThud < 0.035) return;
      lastThud = t;
      const p = 1.25 - TT.clamp(size, 0.5, 1.6) * 0.3 + (Math.random() - 0.5) * 0.1;
      tone('sine', 165 * p, 48 * p, t, 0.24, 0.55 * v);
      tone('triangle', 330 * p, 160 * p, t, 0.06, 0.16 * v);
      noise(t, 0.08, 0.3 * v, 'lowpass', 900);
    },
    drop() {
      if (!live()) return;
      const t = ac.currentTime;
      tone('triangle', 620, 300, t, 0.09, 0.16);
      noise(t, 0.04, 0.07, 'highpass', 3500);
    },
    spawn() {
      if (!live()) return;
      const t = ac.currentTime;
      tone('sine', 280, 560, t, 0.11, 0.07);
    },
    perfect(combo) {
      if (!live()) return;
      const t = ac.currentTime;
      const f = note(523.25, PENTA[Math.min(combo - 1, PENTA.length - 1)]);
      tone('sine', f, null, t, 0.45, 0.28);
      tone('triangle', f * 2, null, t + 0.025, 0.32, 0.1);
      tone('sine', f * 3, null, t + 0.06, 0.22, 0.05);
    },
    nice() {
      if (!live()) return;
      const t = ac.currentTime;
      tone('sine', 440, 560, t, 0.14, 0.12);
    },
    yikes() {
      if (!live()) return;
      const t = ac.currentTime;
      tone('square', 330, 240, t, 0.08, 0.05);
      tone('square', 300, 200, t + 0.09, 0.12, 0.05);
    },
    reward() {
      if (!live()) return;
      const t = ac.currentTime;
      [0, 4, 7, 12, 16].forEach((s, i) => tone('triangle', note(392, s), null, t + i * 0.06, 0.25, 0.14));
    },
    // Wind: rises during the warning, peaks mid-gust, fades out.
    wind(warn, dur, strength) {
      if (!live()) return;
      const t = ac.currentTime;
      const s = ac.createBufferSource();
      s.buffer = noiseBuf;
      s.loop = true;
      const f = ac.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 0.8;
      f.frequency.setValueAtTime(260, t);
      f.frequency.linearRampToValueAtTime(520, t + warn);
      f.frequency.linearRampToValueAtTime(900, t + warn + dur * 0.5);
      f.frequency.linearRampToValueAtTime(380, t + warn + dur + 0.6);
      const g = ac.createGain();
      const v = 0.1 + 0.25 * TT.clamp(strength, 0, 1);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(v * 0.3, t + warn);
      g.gain.linearRampToValueAtTime(v, t + warn + dur * 0.5);
      g.gain.linearRampToValueAtTime(0.0001, t + warn + dur + 0.6);
      s.connect(f);
      f.connect(g);
      g.connect(master);
      s.start(t);
      s.stop(t + warn + dur + 0.7);
    },
    creak(v) {
      if (!live()) return;
      const t = ac.currentTime;
      if (t - lastCreak < 0.9) return;
      lastCreak = t;
      const f = ac.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 700;
      f.Q.value = 4;
      f.connect(master);
      tone('sawtooth', 70 + Math.random() * 25, 55, t, 0.4, 0.12 * v, f);
    },
    crack() {
      if (!live()) return;
      const t = ac.currentTime;
      noise(t, 0.16, 0.45, 'highpass', 1800);
      tone('square', 190, 60, t, 0.12, 0.1);
    },
    splash() {
      if (!live()) return;
      const t = ac.currentTime;
      noise(t, 0.55, 0.35, 'bandpass', 900, 0.6);
      tone('sine', 700, 180, t, 0.25, 0.1);
    },
    over() {
      if (!live()) return;
      const t = ac.currentTime;
      tone('triangle', 440, 110, t, 1.0, 0.2);
      tone('triangle', 330, 70, t + 0.12, 1.1, 0.14);
      noise(t, 0.3, 0.25, 'lowpass', 500);
    },
    best() {
      if (!live()) return;
      const t = ac.currentTime;
      [0, 4, 7, 12].forEach((s, i) => {
        tone('sine', note(523.25, s), null, t + i * 0.08, 0.3, 0.2);
        tone('triangle', note(1046.5, s), null, t + i * 0.08, 0.2, 0.06);
      });
    },
    click() {
      if (!live()) return;
      const t = ac.currentTime;
      tone('sine', 820, 600, t, 0.05, 0.1);
    },
  };
})();
