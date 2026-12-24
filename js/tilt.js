/* Tippy Tower - phone tilt (gyro) input shared by both modes.
   TT.tilt.angle is how far the phone is rolled sideways, in radians, relative
   to how it was held when the run started: positive when the right edge dips. */
window.TT = window.TT || {};
(function () {
  'use strict';
  const T = {
    enabled: false,     // the player chose tilt controls and we are listening
    live: false,        // real sensor readings have arrived
    angle: 0,           // smoothed, calibrated roll (rad)
    raw: 0,             // uncalibrated roll (rad)
    neutral: 0,
    lastT: 0,
    count: 0,           // readings since enable()
  };

  // Is there any chance of motion data here? (A sandboxed frame may still say yes:
  // we only find out for sure when readings arrive.)
  T.maybeSupported = function () {
    if (!('DeviceOrientationEvent' in window)) return false;
    try {
      const pp = document.permissionsPolicy || document.featurePolicy;
      if (pp && pp.allowsFeature && (!pp.allowsFeature('gyroscope') || !pp.allowsFeature('accelerometer'))) return false;
    } catch (e) { /* ignore */ }
    return true;
  };

  function screenAngle() {
    try {
      if (screen.orientation && typeof screen.orientation.angle === 'number') return screen.orientation.angle;
    } catch (e) { /* ignore */ }
    return typeof window.orientation === 'number' ? window.orientation : 0;
  }

  function onOrient(e) {
    if (e.beta == null || e.gamma == null) return;
    const b = e.beta * Math.PI / 180, g = e.gamma * Math.PI / 180;
    // "Up" in the phone's own frame. Its sideways part is the lean we want,
    // and it behaves the same whether the phone is upright or lying flat.
    let ux = -Math.cos(b) * Math.sin(g), uy = Math.sin(b);
    // Turned sideways? Express "up" along the screen's own axes instead of the phone's.
    const a = screenAngle() * Math.PI / 180;
    if (a) { const x = ux * Math.cos(a) - uy * Math.sin(a); uy = ux * Math.sin(a) + uy * Math.cos(a); ux = x; }
    const roll = Math.asin(Math.max(-1, Math.min(1, -ux)));
    // A real sensor streams readings; some desktops send one stray event, so wait for a few.
    if (!T.live && ++T.count >= 3) { T.live = true; T.neutral = roll; T.angle = 0; }
    T.raw = roll;
    const target = roll - T.neutral;
    T.angle += (target - T.angle) * 0.35;
    T.lastT = performance.now();
  }

  // Must be called from a tap (iOS asks for permission).
  T.enable = function () {
    if (!T.maybeSupported()) return Promise.resolve(false);
    const listen = () => {
      if (!T.enabled) { T.count = 0; window.addEventListener('deviceorientation', onOrient); T.enabled = true; }
      return true;
    };
    // iOS (and some newer Chrome builds) ask first. Whatever the answer, we listen
    // anyway and let real readings decide: some browsers answer "denied" yet still send data.
    try {
      const DOE = window.DeviceOrientationEvent;
      if (DOE && typeof DOE.requestPermission === 'function') {
        return DOE.requestPermission().then(listen, listen);
      }
    } catch (e) { /* fall through */ }
    return Promise.resolve(listen());
  };

  T.disable = function () {
    window.removeEventListener('deviceorientation', onOrient);
    T.enabled = false;
    T.live = false;
    T.angle = 0;
  };

  // Treat however the phone is held right now as level.
  T.calibrate = function () { T.neutral = T.raw; T.angle = 0; };

  // Resolves true once readings arrive, false after ms without any.
  T.waitLive = function (ms) {
    return new Promise((res) => {
      const t0 = performance.now();
      (function poll() {
        if (T.live) res(true);
        else if (performance.now() - t0 > ms) res(false);
        else setTimeout(poll, 60);
      })();
    });
  };

  TT.tilt = T;
})();
