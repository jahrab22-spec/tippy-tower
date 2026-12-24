// Head Balance: camera + MediaPipe FaceLandmarker head tracking, and a One Euro filter.
window.HB = window.HB || {};
(() => {
  const MP_VER = '0.10.35';
  const MP_BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + MP_VER;
  const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

  // One Euro filter: smooth when still, responsive when moving fast.
  class OneEuro {
    constructor(minCutoff, beta, dCutoff = 1) { this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff; this.reset(); }
    reset() { this.x = null; this.dx = 0; this.t = 0; }
    static alpha(dt, cutoff) { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
    filter(v, t) {
      if (this.x === null) { this.x = v; this.t = t; this.dx = 0; return v; }
      const dt = Math.max(1e-3, t - this.t); this.t = t;
      const d = (v - this.x) / dt;
      const ad = OneEuro.alpha(dt, this.dCutoff);
      this.dx = ad * d + (1 - ad) * this.dx;
      const a = OneEuro.alpha(dt, this.minCutoff + this.beta * Math.abs(this.dx));
      this.x = a * v + (1 - a) * this.x;
      return this.x;
    }
  }

  // Can this page even ask for the camera? Checked up front so a sandboxed
  // frame (like a published artifact) never triggers a permissions error.
  function cameraBlockReason() {
    if (!window.isSecureContext) return 'Camera mode needs https:// or http://localhost.';
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return 'This browser has no camera access here.';
    try {
      const pp = document.permissionsPolicy || document.featurePolicy;
      if (pp && pp.allowsFeature && !pp.allowsFeature('camera')) return 'This page is embedded in a frame that blocks the camera.';
    } catch (e) { /* ignore */ }
    return '';
  }

  async function fetchBytes(url, onProgress) {
    const res = await fetch(url);
    if (!res.ok) throw new Error('Download failed (' + res.status + ')');
    const total = Number(res.headers.get('content-length')) || 0;
    if (!res.body || !res.body.getReader) {
      const buf = new Uint8Array(await res.arrayBuffer());
      onProgress(buf.length, buf.length);
      return buf;
    }
    const reader = res.body.getReader();
    const chunks = []; let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); got += value.length;
      onProgress(got, total);
    }
    const out = new Uint8Array(got); let o = 0;
    for (const c of chunks) { out.set(c, o); o += c.length; }
    return out;
  }

  function waitFor(test, ms) {
    return new Promise((resolve, reject) => {
      const t0 = performance.now();
      (function poll() {
        if (test()) resolve();
        else if (performance.now() - t0 > ms) reject(new Error('Camera did not start'));
        else setTimeout(poll, 50);
      })();
    });
  }

  // MediaPipe prints routine INFO lines through console.error; drop only those.
  let quieted = false;
  function quietMediaPipeInfo() {
    if (quieted) return;
    quieted = true;
    const orig = console.error;
    console.error = function (...a) {
      if (typeof a[0] === "string" && a[0].startsWith("INFO:")) return;
      return orig.apply(console, a);
    };
  }

  class Tracker {
    constructor(video) {
      this.video = video; this.stream = null; this.lm = null;
      this.lastVT = -1; this.lastTs = 0; this.face = null; this.lastSeen = -1e9; this.fresh = false;
    }

    async openCamera() {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }
      });
      const v = this.video;
      v.srcObject = this.stream; v.muted = true; v.playsInline = true;
      await v.play();
      await waitFor(() => v.videoWidth > 0, 4000);
    }

    // onProgress(fraction 0..1, label)
    async loadModel(onProgress) {
      quietMediaPipeInfo();
      onProgress(0.02, 'Loading face tracker');
      const mp = await import(MP_BASE + '/vision_bundle.mjs');
      const fileset = await mp.FilesetResolver.forVisionTasks(MP_BASE + '/wasm');
      // Download the wasm binary and the model ourselves so we can show real progress.
      // Floors are the real uncompressed sizes: the CDN may report a smaller, compressed length.
      const sizes = { wasm: [0, 11.15e6], model: [0, 3.76e6] };
      const report = () => {
        const got = sizes.wasm[0] + sizes.model[0], tot = sizes.wasm[1] + sizes.model[1];
        onProgress(0.05 + 0.85 * Math.min(1, got / tot), 'Downloading face tracker · ' + (got / 1e6).toFixed(1) + ' of ' + (tot / 1e6).toFixed(1) + ' MB');
      };
      const track = key => (got, total) => { sizes[key][0] = got; sizes[key][1] = Math.max(sizes[key][1], total || 0, got); report(); };
      let wasmUrl = null;
      const [wasmBytes, model] = await Promise.all([
        fetchBytes(fileset.wasmBinaryPath, track('wasm')).catch(() => null),
        fetchBytes(MODEL_URL, track('model'))
      ]);
      if (wasmBytes) {
        wasmUrl = URL.createObjectURL(new Blob([wasmBytes], { type: 'application/wasm' }));
        fileset.wasmBinaryPath = wasmUrl;
      }
      onProgress(0.93, 'Starting face tracker');
      const opts = (delegate, buf) => ({
        baseOptions: { modelAssetBuffer: buf, delegate },
        runningMode: 'VIDEO', numFaces: 1,
        minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.5, minTrackingConfidence: 0.5
      });
      try {
        this.lm = await mp.FaceLandmarker.createFromOptions(fileset, opts('GPU', model.slice()));
      } catch (e) {
        this.lm = await mp.FaceLandmarker.createFromOptions(fileset, opts('CPU', model.slice()));
      }
      onProgress(1, 'Ready');
    }

    // Run detection on each new video frame. Returns the latest landmarks (or null).
    detect(nowMs) {
      this.fresh = false;
      const v = this.video;
      if (!this.lm || v.readyState < 2) return this.face;
      if (v.currentTime === this.lastVT) return this.face;
      this.lastVT = v.currentTime;
      const ts = Math.max(this.lastTs + 1, Math.round(nowMs));
      this.lastTs = ts;
      let r = null;
      try { r = this.lm.detectForVideo(v, ts); } catch (e) { return this.face; }
      this.face = (r && r.faceLandmarks && r.faceLandmarks[0]) || null;
      this.fresh = true;
      if (this.face) this.lastSeen = nowMs;
      return this.face;
    }

    get live() { return !!(this.stream && this.video.videoWidth > 0); }

    stop() {
      try { if (this.stream) this.stream.getTracks().forEach(t => t.stop()); } catch (e) { /* ignore */ }
      this.stream = null; this.face = null;
      try { this.video.pause(); this.video.srcObject = null; } catch (e) { /* ignore */ }
    }
  }

  HB.OneEuro = OneEuro;
  HB.Tracker = Tracker;
  HB.cameraBlockReason = cameraBlockReason;
  HB.MP_BASE = MP_BASE;
})();
