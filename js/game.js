/* Tippy Tower - game logic: physics, input, camera, HUD and menus. */
(function () {
  'use strict';
  const TT = window.TT, R = TT.render, AU = TT.audio;
  const clamp = TT.clamp, easeOutBack = TT.easeOutBack;
  const $ = (id) => document.getElementById(id);

  if (!window.planck) {
    $('loadMsg').textContent = "Couldn't load the physics engine. Check your connection and reload.";
    return;
  }
  const pl = window.planck, V = pl.Vec2;
  R.prepShapes();

  // ---------- tuning ----------
  const PLINTH_HW = 2.2;        // half width of the starting pedestal (m)
  const SEA_Y = R.SEA_Y;
  const STEP = 1 / 120;         // physics step
  const PERFECT_TOL = 0.15;     // centre offset (m) that counts as a perfect drop
  const NICE_TOL = 0.34;
  const WIND_START = 5;         // tower height (m) before the first gust
  const WELD_TMAX = 400;        // twist (N*m) a glue joint holds before it cracks
  const FREEZE_DEPTH = 14;      // blocks this far below the top set solid
  const COMBO_REWARD = 4;       // perfect streak that earns a Mega Plank
  const RAIL_UP = 2.8;          // crane rail height above the grip point
  const LIFT = 2.2;             // how far the empty claw rises
  const TRI_N = (2 / Math.PI) * Math.asin(0.985);
  const TILT_MAX = 0.45;        // most the tower's gravity leans with the phone (rad)
  const MILES = [[10, 'Cloud level!'], [20, 'Sky high!'], [30, 'Into the stars!'], [40, 'Space tower!'], [50, 'Legendary!']];
  const TILT = TT.tilt;
  const HB = window.HB || {};
  const reduceMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- saved data (localStorage can throw inside the sandbox) ----------
  const SKEY = 'tippy-tower-v1';
  const save = { best: 0, bbest: 0, ctrl: 'touch', theme: 'gumdrop', muted: false, plays: 0, tips: {}, daily: null };
  let storageOK = false;
  function loadSave() {
    try {
      const s = localStorage.getItem(SKEY);
      storageOK = true;
      if (s) {
        const d = JSON.parse(s);
        if (d && typeof d === 'object') Object.assign(save, d);
        return true;
      }
    } catch (e) { /* storage unavailable */ }
    return false;
  }
  function persist() {
    try { localStorage.setItem(SKEY, JSON.stringify(save)); } catch (e) { /* ignore */ }
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  function todayKey() {
    const d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function dailyNumber() {
    const d = new Date();
    const a = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.round((a - new Date(2026, 0, 1)) / 864e5) + 1;
  }
  function dailyRec() {
    const k = todayKey();
    if (!save.daily || save.daily.date !== k) save.daily = { date: k, best: 0, tries: 0, placed: 0, perfects: 0, q: '' };
    return save.daily;
  }
  // A theme opens with a tall enough tower OR a big enough balance score.
  function themeOpen(t) { return save.best >= t.unlock || (t.bunlock != null && (save.bbest || 0) >= t.bunlock); }
  function openIds() { return TT.THEMES.filter(themeOpen).map((t) => t.id); }
  function newlyOpen(before) { return TT.THEMES.filter((t) => themeOpen(t) && before.indexOf(t.id) < 0); }
  function vib(p) {
    try {
      // Chrome refuses (and logs) vibration until the person has tapped the page.
      const ua = navigator.userActivation;
      if (ua && !ua.hasBeenActive) return;
      if (navigator.vibrate) navigator.vibrate(p);
    } catch (e) { /* ignore */ }
  }

  // ---------- canvas ----------
  const cvs = $('c'), ctx = cvs.getContext('2d');
  let cw = 1, ch = 1, dpr = 1, ppm = 40, viewW = 9, viewH = 16;
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    cw = Math.max(1, window.innerWidth);
    ch = Math.max(1, window.innerHeight);
    cvs.width = Math.round(cw * dpr);
    cvs.height = Math.round(ch * dpr);
    ppm = Math.min(cw / 7.8, ch / 14);
    viewW = cw / ppm;
    viewH = ch / ppm;
    measureMenu();
    if (G) updateNext();
  }

  // ---------- state ----------
  let G = null;                 // the current world + run
  let mode = 'loading';         // loading | menu | play | dying | over | paused
  let theme = TT.THEMES[0];
  const cam = { x: 0, y: 0, zoom: 1, shake: 0 };
  let last = performance.now();

  const CLOUDS = [];
  for (let i = 0; i < 46; i++) CLOUDS.push({ x: (Math.random() - 0.5) * 22, y: 4 + i * 6 + Math.random() * 4, s: 0.6 + Math.random() * 0.7, sp: 0.15 + Math.random() * 0.25 });

  function colorOf(piece) {
    if (piece.reward) return theme.style === 'neon' ? '#c6ff2b' : '#ffd84d';
    return theme.colors[piece.ci % theme.colors.length];
  }

  function newGame(kind) {
    const daily = kind === 'daily';
    const seed = daily ? TT.hashStr('tippy-tower-' + todayKey()) : (Math.random() * 4294967296) >>> 0;
    const world = pl.World({ gravity: V(0, -10) });
    const ground = world.createBody({ type: 'static', position: V(0, -3) });
    ground.createFixture(pl.Box(PLINTH_HW, 3), { friction: 0.9, restitution: 0.02 });
    ground.setUserData({ isGround: true });
    G = {
      kind, daily, world, ground,
      blocks: [], welds: [], events: [], parts: [], pops: [], streaks: [],
      rngP: TT.mulberry32(seed), rngW: TT.mulberry32(seed ^ 0x9e3779b9),
      t: 0, acc: 0, timeScale: 1,
      active: null, spawned: 0, gen: 0, lastIds: [], lastCi: -1, nextId: 1,
      score: 0, heightNow: 0, towerTop: 0, towerTopS: 0, topBlock: null, wobble: 0,
      combo: 0, maxCombo: 0, perfects: 0, placed: 0, quality: [],
      wind: { state: 'off', t: 0, next: 0, dir: 1, str: 0, dur: 0, warn: 1.5, f: 0 },
      newBest: false, bestAtStart: daily ? dailyRec().best : save.best,
      cause: '', dieT: 0, final: 0, unlocked: [],
      tilt: false, gx: 0, gy: -10, swapUsed: false, mile: 0,
    };
    world.on('begin-contact', onBegin);
    const first = makePiece();
    G.next = makePiece();
    G.claw = { x: 0, cx: 0, y: 0, amp: 2.3, phase: G.rngP() * Math.PI * 2, state: 'lowering', t: 0, lift: 1, open: 0, spread: 0.7, piece: first };
    if (kind === 'menu') buildAttract();
    G.claw.y = gripTarget();
    cam.zoom = 1;
    cam.x = 0;
    cam.y = camTargetY();
    cam.shake = 0;
  }

  // Decorative stack behind the title screen.
  function buildAttract() {
    const stack = [['tub', 0, 0], ['cube', 0.12, 1], ['slab', -0.05, 2], ['hill', 0.05, 4]];
    let y = 0;
    for (const [id, x, ci] of stack) {
      const def = TT.SHAPE[id];
      const b = createBlock({ def, ci, mirror: false }, x, y - def.bbox.minY + 0.004, 0);
      b.landed = true;
      b.landT = -9;
      y += def.bbox.h + 0.004;
    }
    G.towerTop = G.towerTopS = y;
  }

  // ---------- pieces ----------
  function makePiece() {
    const r = G.rngP;
    const pool = TT.SHAPES.filter((s) => s.w > 0 && s.tier <= G.gen);
    let tot = 0;
    for (const s of pool) tot += s.w;
    let def = pool[0];
    for (let tries = 0; tries < 6; tries++) {
      let x = r() * tot;
      def = pool[pool.length - 1];
      for (const s of pool) { x -= s.w; if (x <= 0) { def = s; break; } }
      if (!(G.lastIds[0] === def.id && G.lastIds[1] === def.id)) break;
    }
    G.lastIds.unshift(def.id);
    G.lastIds.length = 2;
    let ci = Math.floor(r() * 12);
    if (ci % theme.colors.length === G.lastCi % theme.colors.length) ci++;
    G.lastCi = ci;
    const m = r() < 0.5;
    G.gen++;
    return { def, ci, mirror: !!def.mirror && m };
  }

  function createBlock(piece, x, y, a) {
    const def = piece.def;
    const body = G.world.createBody({ type: 'dynamic', position: V(x, y), angle: a || 0, linearDamping: 0.05, angularDamping: 0.2 });
    for (const part of def.parts) {
      const verts = part.map((p) => V(piece.mirror ? -p[0] : p[0], p[1]));
      if (piece.mirror) verts.reverse();
      body.createFixture(pl.Polygon(verts), { density: 1, friction: 0.78, restitution: 0.06 });
    }
    const b = {
      isBlock: true, id: G.nextId++, body, def, mirror: piece.mirror, ci: piece.ci, reward: !!piece.reward,
      color: colorOf(piece), sq: 0, sqv: 0, blinkT: 1 + Math.random() * 4, blink: 0, happy: 0, scared: 0,
      landed: false, landT: 0, dead: false, deadT: 0, frozen: false, lastHit: -1, pvx: 0, pvy: 0,
      bb: { minX: 0, maxX: 0, minY: 0, maxY: 0 }, seed: Math.random() * 3,
    };
    body.setUserData(b);
    computeBB(b);
    G.blocks.push(b);
    return b;
  }

  function computeBB(b) {
    const p = b.body.getPosition(), a = b.body.getAngle();
    const c = Math.cos(a), s = Math.sin(a), m = b.mirror ? -1 : 1;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const v of b.def.outline) {
      const vx = v[0] * m, vy = v[1];
      const x = p.x + vx * c - vy * s, y = p.y + vx * s + vy * c;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    const bb = b.bb;
    bb.minX = x0; bb.maxX = x1; bb.minY = y0; bb.maxY = y1;
    return bb;
  }

  function angDiff(a, b) {
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  // ---------- contacts ----------
  function onBegin(contact) {
    const ua = contact.getFixtureA().getBody().getUserData();
    const ub = contact.getFixtureB().getBody().getUserData();
    if (!ua || !ub || !G) return;
    landCheck(ua, ub, contact);
    landCheck(ub, ua, contact);
  }
  function landCheck(u, o, contact) {
    if (!u.isBlock || u.landed) return;
    if (!(o.isGround || (o.isBlock && o.landed))) return;
    u.landed = true;
    u.landT = G.t;
    if (u === G.active) {
      const wm = contact.getWorldManifold(null);
      G.events.push({ u, o, ny: wm ? Math.abs(wm.normal.y) : 1 });
    }
  }

  // Judge a drop the moment it first touches the tower.
  function evalLanding(ev) {
    const p = ev.u, o = ev.o;
    if (p.dead || mode !== 'play') return;
    const pb = computeBB(p);
    const pcx = (pb.minX + pb.maxX) / 2, w = pb.maxX - pb.minX;
    let ocx = 0, oang = 0, ob = null;
    if (o.isBlock) {
      ob = computeBB(o);
      ocx = (ob.minX + ob.maxX) / 2;
      oang = o.body.getAngle();
    }
    const dx = pcx - ocx;
    const ang = angDiff(p.body.getAngle(), oang);
    const flat = ev.ny > 0.6;
    let q = 'ok';
    if (flat && Math.abs(dx) <= PERFECT_TOL && Math.abs(ang) < 0.3) q = 'perfect';
    else if (flat && Math.abs(dx) <= NICE_TOL) q = 'nice';
    else if (ob) {
      const overlap = Math.min(pb.maxX, ob.maxX) - Math.max(pb.minX, ob.minX);
      if (overlap < w * 0.42) q = 'yikes';
    }
    G.placed++;
    if (o.isBlock) o.sqv -= 1.4;
    if (q === 'perfect') {
      // Snap into line and glue it to the block below.
      const pos = p.body.getPosition();
      const nx = pos.x - dx;
      p.body.setTransform(V(nx, pos.y), o.isBlock ? oang : 0);
      if (o.isBlock) {
        p.body.setLinearVelocity(o.body.getLinearVelocity());
        p.body.setAngularVelocity(o.body.getAngularVelocity());
      } else {
        p.body.setLinearVelocity(V(0, 0));
        p.body.setAngularVelocity(0);
      }
      const v = p.body.getLinearVelocity();
      p.pvx = v.x; p.pvy = v.y;
      const j = G.world.createJoint(pl.WeldJoint({ collideConnected: true }, o.isBlock ? o.body : G.ground, p.body, V(nx, pb.minY)));
      G.welds.push({ j, a: o, b: p, stress: 0, over: 0 });
      G.combo++;
      G.perfects++;
      G.maxCombo = Math.max(G.maxCombo, G.combo);
      p.happy = 1.3;
      if (o.isBlock) o.happy = 0.9;
      AU.perfect(G.combo);
      vib(12);
      starBurst(nx, pb.minY, 10 + Math.min(G.combo, 8) * 2);
      popup(G.combo > 1 ? 'PERFECT x' + G.combo : 'PERFECT!', nx, pb.maxY + 0.7, '#ffe14d', 30 + Math.min(G.combo, 6) * 2);
      if (G.combo === 1) tip('glue', 'Perfect drops glue blocks together!');
      if (G.combo % COMBO_REWARD === 0) {
        G.next = { def: TT.SHAPE.beam, ci: G.next.ci, mirror: false, reward: true };
        updateNext();
        AU.reward();
        popup('MEGA PLANK NEXT!', nx, pb.maxY + 1.7, '#7cf0ff', 24, 0.3);
      }
    } else {
      G.combo = 0;
      if (q === 'nice') {
        popup('NICE', pcx, pb.maxY + 0.6, '#ffffff', 24);
        AU.nice();
      } else if (q === 'yikes') {
        popup('YIKES!', pcx, pb.maxY + 0.6, '#ff9f43', 26);
        AU.yikes();
        p.scared = 1.5;
      }
    }
    G.quality.push(q);
  }

  function impact(b, dv) {
    b.lastHit = G.t;
    const k = clamp(dv / 9, 0, 1);
    b.sqv -= Math.min(3.6, dv * 0.34);
    AU.thud(clamp(0.15 + k, 0, 1), Math.sqrt(b.def.area));
    const bb = computeBB(b);
    dust((bb.minX + bb.maxX) / 2, bb.minY, bb.maxX - bb.minX, Math.round(3 + k * 8));
    if (dv > 5) addShake(dv * 0.012);
    if (dv > 6 && b === G.active) vib(18);
  }

  function breakWeld(w) {
    const an = w.j.getAnchorB();
    G.world.destroyJoint(w.j);
    w.j = null;
    AU.crack();
    addShake(0.3);
    vib(25);
    for (let i = 0; i < 12; i++) addPart('chip', an.x, an.y, (Math.random() - 0.5) * 5, Math.random() * 4, 0.7, 0.06, '#ffffff');
    popup('CRACK!', an.x, an.y + 0.7, '#ff5d73', 26);
  }

  // ---------- physics ----------
  function applyWind() {
    const w = G.wind;
    if (w.state !== 'gust' || w.f <= 0) return;
    const base = w.dir * w.str * w.f;
    for (const b of G.blocks) {
      if (b.frozen || b.dead) continue;
      const body = b.body;
      const c = body.getWorldCenter();
      body.applyForceToCenter(V(base * body.getMass() * (0.8 + Math.max(0, c.y) / 80), 0), true);
    }
  }

  function afterStep(h) {
    for (const ev of G.events) evalLanding(ev);
    G.events.length = 0;
    // Impacts: a sudden velocity change (beyond gravity) means something hit.
    for (const b of G.blocks) {
      if (b.frozen || b.dead) continue;
      const v = b.body.getLinearVelocity();
      const dvx = v.x - b.pvx - G.gx * h, dvy = v.y - b.pvy - G.gy * h;
      const dv = Math.sqrt(dvx * dvx + dvy * dvy);
      if (dv > 2.2 && b.landed && G.t - b.lastHit > 0.1) impact(b, dv);
      b.pvx = v.x;
      b.pvy = v.y;
    }
    // Glue joints crack when twisted too hard.
    const inv = 1 / h;
    for (const w of G.welds) {
      if (!w.j) continue;
      const s = Math.abs(w.j.getReactionTorque(inv)) / WELD_TMAX;
      w.stress += (s - w.stress) * 0.08;
      if (s > 1) {
        w.over += h;
        if (w.over > 0.1 && mode === 'play') breakWeld(w);
      } else w.over = Math.max(0, w.over - h * 0.5);
    }
  }

  function tiltGravity() {
    let a = 0;
    if (G.tilt && TILT.live && (mode === 'play' || mode === 'dying')) {
      a = TILT.angle;
      a = Math.abs(a) < 0.02 ? 0 : a - Math.sign(a) * 0.02;
      a = clamp(a * 1.15, -TILT_MAX, TILT_MAX);
    }
    const gx = 10 * Math.sin(a), gy = -10 * Math.cos(a);
    if (Math.abs(gx - G.gx) > 1e-3 || Math.abs(gy - G.gy) > 1e-3) {
      G.gx = gx; G.gy = gy;
      G.world.setGravity(V(gx, gy));
    }
    G.tiltA = a;
  }

  function physics(dt) {
    tiltGravity();
    G.acc += dt;
    let n = 0;
    while (G.acc >= STEP && n < 6) {
      applyWind();
      G.world.step(STEP, 10, 6);
      afterStep(STEP);
      G.acc -= STEP;
      n++;
    }
    if (n >= 6) G.acc = 0;
  }

  // ---------- wind ----------
  function updateWind(dt) {
    const w = G.wind;
    w.t += dt;
    if (w.state === 'off') {
      if (G.score >= WIND_START) { w.state = 'calm'; w.t = 0; w.next = 1.5; }
      return;
    }
    if (w.state === 'calm') {
      if (w.t >= w.next) {
        const r = G.rngW;
        w.dir = r() < 0.5 ? -1 : 1;
        w.str = Math.min(2.2, 0.45 + G.score * 0.025) * (0.8 + r() * 0.4);
        w.dur = 1.8 + r() * 1.6;
        w.state = 'warn';
        w.t = 0;
        AU.wind(w.warn, w.dur, w.str / 2.2);
        tip('wind', 'Wind! Wide bases and glued blocks resist gusts.');
      }
    } else if (w.state === 'warn') {
      if (w.t >= w.warn) { w.state = 'gust'; w.t = 0; }
    } else if (w.state === 'gust') {
      const k = w.t / w.dur;
      if (k >= 1) {
        w.state = 'calm';
        w.t = 0;
        w.f = 0;
        w.next = TT.lerp(8, 4.5, clamp(G.score / 70, 0, 1)) + G.rngW() * 4;
      } else {
        w.f = Math.pow(Math.sin(Math.PI * k), 1.2) * (1 + 0.18 * Math.sin(w.t * 11));
      }
    }
  }

  // ---------- crane ----------
  function gap() { return mode === 'menu' || mode === 'loading' ? 1.2 : clamp(viewH * 0.18, 3, 4.5); }
  function gripTarget() { return G.towerTopS + gap() + G.claw.piece.def.bbox.h; }
  // Where the first menu button starts (px), so the title-screen tower can stand on it.
  let menuTop = 0;
  function measureMenu() {
    const r = $('playBtn').getBoundingClientRect();
    if (r.height > 0) menuTop = r.top;
  }
  function camTargetY() {
    if (mode === 'menu' || mode === 'loading') {
      return menuTop > 0 ? (menuTop - 6 - ch / 2) / ppm : viewH * 0.12;
    }
    return Math.max(viewH / 2 - 3.4, G.claw.y + RAIL_UP - viewH * 0.3); // rail sits just under the HUD
  }
  function tri(p) { return ((2 / Math.PI) * Math.asin(0.985 * Math.sin(p))) / TRI_N; }

  function updateClaw(dt) {
    const c = G.claw;
    c.t += dt;
    const tb = G.topBlock;
    const tx = tb ? (tb.bb.minX + tb.bb.maxX) / 2 : 0;
    c.cx += (clamp(tx, -1.8, 1.8) - c.cx) * Math.min(1, dt * 1.2);
    const period = Math.max(1.5, 3.4 - G.spawned * 0.05);
    c.phase += (dt * Math.PI * 2) / period;
    c.x = c.cx + c.amp * tri(c.phase);
    c.y += (gripTarget() - c.y) * Math.min(1, dt * 4);
    c.spread += (Math.min(c.piece.def.bbox.w / 2 + 0.06, 1.3) - c.spread) * Math.min(1, dt * 10);
    if (c.state === 'empty') {
      c.open = Math.min(1, c.open + dt * 7);
      c.lift = Math.min(1, c.lift + dt * 2.5);
      const a = G.active;
      const settled = !a || a.dead || (a.landed && G.t - a.landT > 0.25);
      if (mode === 'play' && (settled || c.t > 3)) {
        c.piece = G.next;
        G.next = makePiece();
        c.state = 'lowering';
        c.t = 0;
        c.open = 0;
        updateNext();
        AU.spawn();
      }
    } else if (c.state === 'lowering') {
      const k = Math.min(1, c.t / 0.3);
      c.lift = 1 - easeOutBack(k);
      if (k >= 1) { c.state = 'ready'; c.lift = 0; }
    }
  }

  function drop() {
    if (mode !== 'play') return;
    const c = G.claw;
    if (c.state !== 'ready') return;
    const piece = c.piece;
    const b = createBlock(piece, c.x, c.y - piece.def.bbox.maxY, 0);
    b.body.setLinearVelocity(V(0, -1.5));
    b.pvy = -1.5;
    b.sqv = 1.6;
    G.active = b;
    G.spawned++;
    G.swapUsed = false;
    $('nextBox').classList.remove('used');
    c.state = 'empty';
    c.t = 0;
    AU.drop();
    vib(8);
    $('hint').hidden = true;
  }

  // Swap the hanging block with the next one, once per drop.
  function swapPiece() {
    if (mode !== 'play' || !G || G.swapUsed) return;
    const c = G.claw;
    if (c.state !== 'ready' && c.state !== 'lowering') return;
    const p = c.piece;
    c.piece = G.next;
    G.next = p;
    G.swapUsed = true;
    $('nextBox').classList.add('used');
    c.state = 'lowering';
    c.t = 0;
    updateNext();
    AU.spawn();
    vib(8);
    tip('swap', 'Swapped! You get one swap per drop.');
  }

  // ---------- tower bookkeeping ----------
  function killBlock(b) {
    b.dead = true;
    b.deadT = G.t;
    const p = b.body.getPosition();
    b.body.setLinearDamping(3.5);
    b.body.setAngularDamping(2);
    b.body.setGravityScale(0.35);
    for (let i = 0; i < 16; i++) addPart('drop', p.x + (Math.random() - 0.5) * 1.2, SEA_Y, (Math.random() - 0.5) * 3, 3 + Math.random() * 5, 0.9, 0.07 + Math.random() * 0.07, theme.foam);
    AU.splash();
    if (mode === 'play') gameOver(b === G.active && !b.landed ? 'missed' : 'toppled');
  }

  function measure() {
    let topAny = 0, topSet = 0, topBlk = null, wob = 0;
    for (let i = G.blocks.length - 1; i >= 0; i--) {
      const b = G.blocks[i];
      if (b.dead) {
        if (G.t - b.deadT > 4) { G.world.destroyBody(b.body); G.blocks.splice(i, 1); }
        continue;
      }
      const bb = computeBB(b);
      if (bb.maxY < -0.7 || Math.abs(bb.minX) > 40) { killBlock(b); continue; }
      if (!b.landed) continue;
      if (bb.maxY > topAny) topAny = bb.maxY;
      const v = b.body.getLinearVelocity();
      if (b.frozen || (v.x * v.x + v.y * v.y < 0.3 && G.t - b.landT > 0.25)) {
        if (bb.maxY > topSet) { topSet = bb.maxY; topBlk = b; }
      }
      if (!b.frozen) wob += Math.abs(b.body.getAngularVelocity());
    }
    G.towerTop = topAny;
    G.heightNow = topSet;
    if (topBlk) G.topBlock = topBlk;
    if (G.topBlock && G.topBlock.dead) G.topBlock = null;
    G.wobble = wob;
    if (mode === 'play' && topSet > G.score) {
      G.score = topSet;
      const ms = MILES[G.mile];
      if (ms && G.score >= ms[0]) {
        G.mile++;
        popup(ms[0] + ' m', 0, G.score + 2.4, '#ffd84d', 40);
        popup(ms[1], 0, G.score + 1.6, '#ffffff', 26, 0.15);
        for (let i = 0; i < 26; i++) addPart('conf', (Math.random() - 0.5) * 5, G.score + 2 + Math.random() * 2, (Math.random() - 0.5) * 4, Math.random() * 3, 1.4, 0.08, theme.colors[i % theme.colors.length]);
        AU.reward();
        vib([15, 25, 15]);
      }
      if (!G.newBest && G.bestAtStart > 0 && G.score > G.bestAtStart) {
        G.newBest = true;
        popup('NEW BEST!', 0, G.score + 1.6, '#7cf0ff', 34);
        for (let i = 0; i < 40; i++) addPart('conf', (Math.random() - 0.5) * 6, G.score + 2 + Math.random() * 2, (Math.random() - 0.5) * 4, Math.random() * 3, 1.6, 0.09, theme.colors[i % theme.colors.length]);
        AU.best();
        vib([20, 30, 20]);
      }
    }
    // Deep blocks set solid so tall towers stay cheap and stable.
    if (mode === 'play') {
      for (const b of G.blocks) {
        if (b.frozen || b.dead || !b.landed || b === G.active) continue;
        if (b.bb.maxY < topAny - FREEZE_DEPTH) {
          const v = b.body.getLinearVelocity();
          if (v.x * v.x + v.y * v.y < 0.01 && Math.abs(b.body.getAngularVelocity()) < 0.05) {
            b.body.setStatic();
            b.frozen = true;
          }
        }
      }
    }
  }

  function gameOver(cause) {
    if (mode !== 'play') return;
    mode = 'dying';
    G.cause = cause;
    G.dieT = 0;
    G.timeScale = 0.3;
    AU.over();
    vib([30, 50, 90]);
    addShake(0.6);
    $('hint').hidden = true;
    $('combo').hidden = true;
    $('wind').hidden = true;
    const sc = Math.round(G.score * 10) / 10;
    G.final = sc;
    const before = openIds();
    save.plays++;
    if (sc > save.best) save.best = sc;
    if (G.daily) {
      const d = dailyRec();
      d.tries++;
      if (sc >= d.best) { d.best = sc; d.placed = G.placed; d.perfects = G.perfects; d.q = qString(); }
    }
    G.unlocked = newlyOpen(before);
    persist();
  }

  // ---------- effects ----------
  function addShake(a) { cam.shake = Math.min(1, cam.shake + a); }
  function addPart(type, x, y, vx, vy, life, size, color) {
    if (G.parts.length > 280) G.parts.shift();
    G.parts.push({ type, x, y, vx, vy, life, max: life, size, color, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12 });
  }
  function dust(x, y, w, n) {
    const col = theme.night ? '#c9b8ff' : '#ffffff';
    for (let i = 0; i < n; i++) addPart('dust', x + (Math.random() - 0.5) * w, y, (Math.random() - 0.5) * 2.4, Math.random() * 0.9, 0.45 + Math.random() * 0.3, 0.1 + Math.random() * 0.12, col);
  }
  function starBurst(x, y, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 2.5 + Math.random() * 4;
      addPart('star', x, y, Math.cos(a) * s, Math.abs(Math.sin(a)) * s + 1, 0.7 + Math.random() * 0.3, 0.1 + Math.random() * 0.08, i % 3 ? '#ffe14d' : '#ffffff');
    }
  }
  function popup(text, x, y, color, size, delay) {
    G.pops.push({ text, x, y, color, size, t: -(delay || 0) });
  }
  let toastTimer = 0;
  function showToast(text, ms) {
    const el = $('toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms || 2800);
  }
  function tip(key, text) {
    if (save.tips[key]) return;
    save.tips[key] = 1;
    persist();
    showToast(text);
  }

  function updateBlocks(dt) {
    for (const b of G.blocks) {
      b.sqv += (-280 * b.sq - 11 * b.sqv) * dt;
      b.sq = clamp(b.sq + b.sqv * dt, -0.35, 0.35);
      b.blinkT -= dt;
      if (b.blinkT < 0) { b.blink = 0.13; b.blinkT = 2 + Math.random() * 4; }
      b.blink -= dt;
      b.happy -= dt;
      b.scared -= dt;
    }
  }
  function updateParticles(dt) {
    const ps = G.parts;
    let j = 0;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      if (p.type === 'dust') { p.vx *= 1 - dt * 3; p.vy *= 1 - dt * 3; }
      else if (p.type === 'conf') { p.vy -= 3 * dt; p.vx *= 1 - dt; p.vx += G.wind.dir * G.wind.f * dt * 2; }
      else p.vy -= 9 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      ps[j++] = p;
    }
    ps.length = j;
  }
  function updatePops(dt) {
    let j = 0;
    for (const p of G.pops) { p.t += dt; if (p.t < 1.15) G.pops[j++] = p; }
    G.pops.length = j;
  }
  function updateStreaks(dt) {
    const w = G.wind;
    const rate = w.state === 'warn' ? 5 : w.state === 'gust' ? 45 * w.f : 0;
    if (Math.random() < rate * dt) {
      G.streaks.push({ x: w.dir > 0 ? -80 : cw + 80, y: Math.random() * ch, len: 40 + Math.random() * 90, sp: (700 + Math.random() * 500) * w.dir, a: w.state === 'warn' ? 0.25 : 0.45 });
    }
    let j = 0;
    for (const s of G.streaks) { s.x += s.sp * dt; if (s.x > -200 && s.x < cw + 200) G.streaks[j++] = s; }
    G.streaks.length = j;
    for (const c of CLOUDS) {
      c.x += (c.sp + w.dir * w.f * 2) * dt;
      if (c.x > 14) c.x -= 28;
      if (c.x < -14) c.x += 28;
    }
  }

  function updateCamera(dt) {
    let tz = 1;
    const ending = mode === 'dying' || mode === 'over';
    const fr = G.overFrac || 0.5; // share of the screen above the result card
    if (ending) {
      const need = Math.max(G.towerTop, G.score, 2) + 2.4 + 1.6;
      tz = clamp((viewH * (fr - 0.05)) / need, 0.12, 1);
    }
    cam.zoom += (tz - cam.zoom) * Math.min(1, dt * 2);
    const ty = ending ? -1.6 + (fr - 0.5) * (viewH / cam.zoom) : camTargetY();
    cam.y += (ty - cam.y) * Math.min(1, dt * 3);
    cam.shake = Math.max(0, cam.shake - dt * 1.8);
  }

  // ---------- update ----------
  function update(dt) {
    G.t += dt;
    const sdt = dt * G.timeScale;
    if (mode === 'play') updateWind(sdt);
    else if (G.wind.state !== 'off') { G.wind.state = 'calm'; G.wind.f = Math.max(0, G.wind.f - dt); }
    physics(sdt);
    measure();
    G.towerTopS += (G.towerTop - G.towerTopS) * Math.min(1, dt * 2.5);
    if (mode === 'play' || mode === 'menu') updateClaw(dt);
    if (mode === 'dying') {
      G.dieT += dt;
      G.timeScale = Math.min(1, G.timeScale + dt * 0.4);
      if (G.dieT > 1.7) showOver();
    }
    updateBlocks(sdt);
    updateParticles(sdt);
    updatePops(dt);
    updateStreaks(dt);
    updateCamera(dt);
    if (mode === 'play') {
      if (G.wobble > 2.2) AU.creak(clamp(G.wobble / 6, 0.3, 1));
      updateHUD();
    }
  }

  // ---------- draw ----------
  function faceOf(b) {
    if (b.dead) return 'dead';
    if (b.happy > 0) return 'happy';
    if (b === G.active && !b.landed) return 'fall';
    if (mode === 'dying' || mode === 'over') return 'scared';
    if (b.scared > 0 || Math.abs(b.body.getAngularVelocity()) > 0.9) return 'scared';
    if (G.wind.state === 'gust' && G.wind.f > 0.4 && b.bb.minY > 3) return 'scared';
    if (b.blink > 0) return 'blink';
    return 'idle';
  }

  const drawObj = { def: null, mirror: false, color: '', x: 0, y: 0, a: 0, sq: 0, face: 'idle', lookX: 0, lookY: 0, seed: 0 };

  function draw() {
    const S = ppm * cam.zoom;
    const visW = cw / S, visH = ch / S;
    let shx = 0, shy = 0;
    if (cam.shake > 0) {
      const a = cam.shake * (reduceMotion ? 4 : 14);
      shx = (Math.random() * 2 - 1) * a;
      shy = (Math.random() * 2 - 1) * a;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const base0 = viewH / 2 - 3.4;
    const dy = Math.max(0, cam.y - base0);
    R.drawSky(ctx, cw, ch, theme, dy, G.t);
    R.drawSun(ctx, cw * 0.8, ch * 0.2 + dy * S * 0.05, Math.min(cw, ch) * 0.07, theme);
    // far scenery with parallax
    const hy1 = ch / 2 + (base0 + dy * 0.12 - SEA_Y) * S;
    const hy2 = ch / 2 + (base0 + dy * 0.25 - SEA_Y) * S;
    R.drawHills(ctx, cw, ch, hy1, S, theme.far[0], 2.4, 1.3);
    R.drawHills(ctx, cw, ch, hy2, S, theme.far[1], 1.3, 4.1);
    const cloudA = theme.night ? 0.12 : 0.85;
    for (const c of CLOUDS) {
      const sy = ch / 2 + (base0 + dy * 0.6 - c.y) * S;
      if (sy < -80 || sy > ch + 80) continue;
      R.drawCloud(ctx, cw / 2 + c.x * S, sy, c.s * S, cloudA, '#ffffff');
    }

    // world
    const ox = cw / 2 - cam.x * S + shx, oy = ch / 2 + cam.y * S + shy;
    ctx.setTransform(dpr * S, 0, 0, -dpr * S, dpr * ox, dpr * oy);
    const left = cam.x - visW / 2 - 1, right = cam.x + visW / 2 + 1;
    const bottom = cam.y - visH / 2 - 1, top = cam.y + visH / 2 + 1;
    R.drawSea(ctx, theme, left, right, bottom, G.t, false);
    R.drawPlinth(ctx, theme, PLINTH_HW);

    const c = G.claw;
    const showClaw = mode === 'play' || mode === 'menu' || mode === 'paused';
    const gy = c.y + c.lift * LIFT;
    const lookTX = c.x, lookTY = gy - 0.6;
    for (const b of G.blocks) {
      if (b.bb.maxY < bottom || b.bb.minY > top) continue;
      const p = b.body.getPosition();
      drawObj.def = b.def; drawObj.mirror = b.mirror; drawObj.color = b.color;
      drawObj.x = p.x; drawObj.y = p.y; drawObj.a = b.body.getAngle();
      drawObj.sq = b.sq; drawObj.face = faceOf(b); drawObj.seed = b.seed;
      if (drawObj.face === 'fall' || !showClaw) { drawObj.lookX = 0; drawObj.lookY = -1; }
      else {
        const lx = lookTX - p.x, ly = lookTY - p.y, l = Math.hypot(lx, ly) || 1;
        drawObj.lookX = lx / l; drawObj.lookY = ly / l;
      }
      R.drawBlock(ctx, drawObj, theme, G.t);
    }
    for (const w of G.welds) {
      if (!w.j || w.b.dead) continue;
      const an = w.j.getAnchorB();
      R.drawGlue(ctx, an.x, an.y, w.b.body.getAngle(), w.stress, G.t, theme);
    }

    if (showClaw) {
      const pc = c.piece, def = pc.def;
      if (c.state !== 'empty') {
        const px = c.x, py = gy - def.bbox.maxY;
        if (mode === 'play' && c.state === 'ready') drawGuide(px, py, pc);
        drawObj.def = def; drawObj.mirror = pc.mirror; drawObj.color = colorOf(pc);
        drawObj.x = px; drawObj.y = py; drawObj.a = 0; drawObj.sq = 0; drawObj.seed = 0;
        drawObj.face = 'idle'; drawObj.lookX = 0; drawObj.lookY = -1;
        R.drawBlock(ctx, drawObj, theme, G.t);
      }
      R.drawClaw(ctx, c.x, c.y, c.lift * (LIFT / 2.6), c.open, c.spread, mode === 'menu' ? top : c.y + RAIL_UP, left, right, theme);
    }
    R.drawParticles(ctx, G.parts);
    R.drawSea(ctx, theme, left, right, bottom, G.t, true);

    // screen-space overlays
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (G.kind !== 'menu') drawMarkers(S, oy);
    if (G.streaks.length) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      for (const s of G.streaks) {
        ctx.globalAlpha = s.a;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x - Math.sign(s.sp) * s.len, s.y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    const k = clamp(cw / 390, 0.9, 1.3);
    for (const p of G.pops) {
      if (p.t < 0) continue;
      const sc = p.t < 0.18 ? easeOutBack(p.t / 0.18) : 1;
      const al = p.t > 0.75 ? Math.max(0, 1 - (p.t - 0.75) / 0.4) : 1;
      const sx = ox + (p.x - cam.x) * S, sy = oy - (p.y + p.t * 1.1) * S;
      R.drawPopup(ctx, p.text, clamp(sx, 110, cw - 110), sy, sc, al, p.color, p.size * k);
    }
  }

  // Dotted drop line; it turns gold when the drop would be perfect.
  function drawGuide(px, py, pc) {
    const bb = pc.def.bbox, m = pc.mirror ? -1 : 1;
    const x0 = px + Math.min(bb.minX * m, bb.maxX * m), x1 = px + Math.max(bb.minX * m, bb.maxX * m);
    const gx = (x0 + x1) / 2;
    let landY = SEA_Y, tcx = null;
    for (const b of G.blocks) {
      if (!b.landed || b.dead) continue;
      const o = b.bb;
      if (o.maxX > x0 && o.minX < x1 && o.maxY > landY) { landY = o.maxY; tcx = (o.minX + o.maxX) / 2; }
    }
    if (tcx === null && x1 > -PLINTH_HW && x0 < PLINTH_HW) { landY = 0; tcx = 0; }
    const aligned = tcx !== null && Math.abs(gx - tcx) <= PERFECT_TOL;
    ctx.save();
    ctx.strokeStyle = aligned ? '#ffe14d' : theme.night ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.75)';
    ctx.lineWidth = aligned ? 0.1 : 0.06;
    ctx.setLineDash([0.2, 0.18]);
    ctx.beginPath();
    ctx.moveTo(gx, py + bb.minY - 0.1);
    ctx.lineTo(gx, landY + 0.05);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.moveTo(x0, landY + 0.06);
    ctx.lineTo(x1, landY + 0.06);
    ctx.stroke();
    ctx.restore();
  }

  function drawMarkers(S, oy) {
    const visTop = (oy - 0) / S, visBot = (oy - ch) / S;
    const step = cam.zoom < 0.45 ? 10 : 5;
    ctx.font = '600 13px Fredoka, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    for (let m = step; m <= visTop + step; m += step) {
      if (m < visBot) continue;
      const y = oy - m * S;
      if (y < 0 || y > ch) continue;
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, y - 1, 14, 2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#2b1b2e';
      ctx.strokeText(m + ' m', 18, y);
      ctx.fillText(m + ' m', 18, y);
    }
    ctx.globalAlpha = 1;
    const best = G.kind === 'menu' ? save.best : G.bestAtStart;
    if (best > 0.5) {
      const y = oy - best * S;
      if (y > 0 && y < ch) {
        ctx.strokeStyle = '#ffe14d';
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(cw, y);
        ctx.stroke();
        ctx.setLineDash([]);
        const label = (G.daily ? 'TODAY ' : 'BEST ') + best.toFixed(1);
        ctx.font = '700 14px Fredoka, system-ui, sans-serif';
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = '#ffe14d';
        ctx.strokeStyle = '#2b1b2e';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(cw - tw - 26, y - 13, tw + 16, 26, 13); else ctx.rect(cw - tw - 26, y - 13, tw + 16, 26);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#2b1b2e';
        ctx.fillText(label, cw - tw - 18, y + 1);
      }
    }
  }

  // ---------- HUD ----------
  const hudCache = {};
  function setText(el, key, txt) {
    if (hudCache[key] !== txt) { hudCache[key] = txt; el.textContent = txt; }
  }
  function updateHUD() {
    setText($('scoreNum'), 'score', G.score.toFixed(1));
    setText($('bestLine'), 'best', (G.daily ? 'Today ' : 'Best ') + Math.max(G.bestAtStart, G.score).toFixed(1) + ' m');
    const ce = $('combo');
    if (G.combo >= 2) {
      ce.hidden = false;
      if (hudCache.combo !== G.combo) {
        hudCache.combo = G.combo;
        ce.textContent = 'Perfect x' + G.combo;
        ce.classList.remove('pop');
        void ce.offsetWidth;
        ce.classList.add('pop');
      }
    } else { ce.hidden = true; hudCache.combo = 0; }
    if (G.tilt) {
      const lv = $('level');
      const a = G.tiltA || 0;
      const pos = (50 + (a / TILT_MAX) * 38).toFixed(1) + '%';
      if (hudCache.lvlPos !== pos) { hudCache.lvlPos = pos; lv.firstElementChild.style.left = pos; }
      const off = Math.abs(a) > 0.12;
      if (hudCache.lvl !== off) { hudCache.lvl = off; lv.classList.toggle('off', off); }
    }
    const w = G.wind, we = $('wind');
    const ws = w.state === 'warn' || w.state === 'gust' ? w.state : '';
    if (hudCache.wind !== ws + w.dir) {
      hudCache.wind = ws + w.dir;
      we.hidden = !ws;
      we.className = 'chip ' + ws + (w.dir < 0 ? ' left' : '');
      $('windTxt').textContent = ws === 'warn' ? 'Gust coming' : 'Gust!';
    }
  }
  function updateNext() {
    if (!G || !G.next) return;
    R.drawPreview($('nextCv'), { def: G.next.def, mirror: G.next.mirror, color: colorOf(G.next) }, theme);
  }

  // ---------- screens ----------
  const SCREENS = ['menu', 'themes', 'pause', 'over'];
  function show(id) {
    for (const s of SCREENS) $(s).hidden = s !== id;
  }
  function blurActive() {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }

  // Turn on the tilt sensor if the player picked tilt. Resolves to the controls to use.
  function prepControls() {
    if (save.ctrl !== 'tilt') return Promise.resolve('touch');
    if (TILT.live) { TILT.calibrate(); return Promise.resolve('tilt'); }
    return TILT.enable().then((ok) => (ok ? TILT.waitLive(1200) : false)).then((live) => {
      if (live) { TILT.calibrate(); return 'tilt'; }
      TILT.disable();
      showToast("No tilt sensor here, so it's touch for now. Open the game in your phone's browser to tilt.", 4200);
      return 'touch';
    });
  }
  let starting = false;
  function begin(fn) {
    if (starting) return;
    starting = true;
    AU.init();
    AU.click();
    prepControls().then((c) => { starting = false; fn(c); }, () => { starting = false; fn('touch'); });
  }

  function startRun(kind, ctrl) {
    AU.init();
    mode = 'play';
    newGame(kind);
    G.tilt = ctrl === 'tilt';
    $('level').hidden = !G.tilt;
    $('nextBox').classList.remove('used');
    $('hint').textContent = G.tilt ? 'Tap to drop · keep it level' : 'Tap to drop';
    show(null);
    $('hud').hidden = false;
    $('modeTag').hidden = !G.daily;
    $('modeTag').textContent = 'Daily No. ' + dailyNumber();
    $('combo').hidden = true;
    $('wind').hidden = true;
    for (const k in hudCache) delete hudCache[k];
    updateHUD();
    updateNext();
    $('hint').hidden = save.plays >= 3 && !(G.tilt && !save.tips.tiltHint);
    if (G.tilt && !save.tips.tiltHint) { save.tips.tiltHint = 1; persist(); }
    blurActive();
    last = performance.now();
  }

  function startBalance(ctrl) {
    if (!HB.start) return;
    AU.init();
    mode = 'away';
    show(null);
    $('hud').hidden = true;
    $('hint').hidden = true;
    AU.suspend();
    HB.syncMute(save.muted);
    HB.start(ctrl);
  }

  function toMenu() {
    AU.click();
    mode = 'menu';
    newGame('menu');
    show('menu');
    $('hud').hidden = true;
    $('hint').hidden = true;
    refreshMenu();
  }

  function refreshMenu() {
    $('menuBest').textContent = save.best.toFixed(1) + ' m';
    $('menuBBest').textContent = String(save.bbest || 0);
    $('ctrlName').textContent = save.ctrl === 'tilt' ? 'Tilt' : 'Touch';
    const d = save.daily && save.daily.date === todayKey() ? save.daily : null;
    $('dailyInfo').textContent = d && d.tries ? 'No. ' + dailyNumber() + ' · ' + d.best.toFixed(1) + ' m' : 'No. ' + dailyNumber();
    const mb = $('muteBtn2');
    mb.textContent = save.muted ? 'Sound off' : 'Sound on';
    mb.setAttribute('aria-pressed', String(save.muted));
  }

  function pause() {
    if (mode !== 'play') return;
    mode = 'paused';
    show('pause');
    AU.suspend();
  }
  function resume() {
    if (mode !== 'paused') return;
    AU.init();
    mode = 'play';
    show(null);
    blurActive();
    last = performance.now();
  }

  function setMuted(m) {
    save.muted = m;
    AU.setMuted(m);
    persist();
    $('muteWave').style.display = m ? 'none' : '';
    $('muteX').hidden = !m;
    $('muteBtn').setAttribute('aria-label', m ? 'Sound off' : 'Sound on');
    if (HB.syncMute) HB.syncMute(m);
    refreshMenu();
  }

  function showOver() {
    mode = 'over';
    show('over');
    $('hud').hidden = true;
    $('overTitle').textContent = G.cause === 'missed' ? 'Splash!' : 'Toppled!';
    $('overKind').textContent = G.daily ? 'Daily challenge No. ' + dailyNumber() : '';
    $('overScore').innerHTML = G.final.toFixed(1) + '<small>m</small>';
    const isBest = G.final > G.bestAtStart && G.final > 0;
    const best = G.daily ? dailyRec().best : save.best;
    const ob = $('overBest');
    ob.className = isBest ? 'nb' : '';
    ob.textContent = isBest ? (G.daily ? 'Best today!' : 'New best!') : (G.daily ? 'Today ' : 'Best ') + best.toFixed(1) + ' m';
    $('overStats').textContent = G.placed + ' blocks · ' + G.perfects + ' perfect · best streak ' + G.maxCombo;
    const um = $('unlockMsg');
    um.hidden = !G.unlocked.length;
    um.textContent = G.unlocked.length ? 'New theme unlocked: ' + G.unlocked.map((t) => t.name).join(', ') : '';
    $('copyBtn').hidden = !G.daily;
    $('copyBtn').textContent = 'Copy result';
    $('copyText').hidden = true;
    const card = $('over').querySelector('.card').getBoundingClientRect();
    G.overFrac = clamp(card.top / ch, 0.3, 0.7);
    if (isBest) { AU.best(); }
  }

  const Q_EMOJI = { perfect: '🟩', nice: '🟨', ok: '⬜', yikes: '🟧' };
  function qString() { return G.quality.map((q) => Q_EMOJI[q] || '⬜').join(''); }
  function resultText() {
    const d = dailyRec();
    const sq = Array.from(d.q || '').slice(0, 30);
    const rows = [];
    for (let i = 0; i < sq.length; i += 10) rows.push(sq.slice(i, i + 10).join(''));
    return 'Tippy Tower · Daily No. ' + dailyNumber() + '\n' + d.best.toFixed(1) + ' m · ' + d.placed + ' blocks · ' + d.perfects + ' perfect' + (rows.length ? '\n' + rows.join('\n') : '');
  }
  async function copyResult() {
    const txt = resultText();
    const btn = $('copyBtn');
    try {
      await navigator.clipboard.writeText(txt);
      btn.textContent = 'Copied!';
    } catch (e) {
      const ta = $('copyText');
      ta.value = txt;
      ta.hidden = false;
      ta.focus();
      ta.select();
      btn.textContent = 'Copy blocked: select the text';
    }
  }

  function openThemes() {
    AU.click();
    show('themes');
    renderThemes();
  }
  function renderThemes() {
    const grid = $('themeGrid');
    grid.innerHTML = TT.THEMES.map((t) => {
      const locked = !themeOpen(t);
      const sel = t.id === theme.id;
      return '<button class="tcard' + (sel ? ' sel' : '') + '" data-id="' + t.id + '"' + (locked ? ' aria-disabled="true"' : '') + '><canvas></canvas><b>' + t.name + '</b><span>' + (locked ? t.unlock + ' m tower or ' + t.bunlock + ' balanced' : sel ? 'Selected' : 'Tap to use') + '</span></button>';
    }).join('');
    requestAnimationFrame(() => {
      for (const el of grid.querySelectorAll('.tcard')) {
        const t = TT.THEME[el.dataset.id];
        R.drawThemeCard(el.querySelector('canvas'), t, !themeOpen(t));
      }
    });
  }
  function pickTheme(id) {
    const t = TT.THEME[id];
    if (!t || !themeOpen(t)) { AU.yikes(); return; }
    theme = t;
    save.theme = id;
    persist();
    AU.click();
    document.documentElement.style.setProperty('--sky', t.sky[0]);
    if (G) for (const b of G.blocks) b.color = colorOf(b);
    if (HB.refreshTheme) HB.refreshTheme();
    renderThemes();
    updateNext();
  }

  // ---------- input ----------
  cvs.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    AU.init();
    if (mode === 'play') drop();
  });
  addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowDown') {
      if (mode === 'play') { e.preventDefault(); AU.init(); drop(); }
    } else if (e.code === 'KeyS' || e.code === 'ArrowUp') {
      if (mode === 'play') { e.preventDefault(); swapPiece(); }
    } else if (e.code === 'Escape' || e.code === 'KeyP') {
      if (mode === 'play') pause();
      else if (mode === 'paused') resume();
    }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  addEventListener('resize', resize);

  $('playBtn').addEventListener('click', () => begin((c) => startRun('play', c)));
  $('dailyBtn').addEventListener('click', () => begin((c) => startRun('daily', c)));
  $('balBtn').addEventListener('click', () => begin((c) => startBalance(c)));
  $('camBtn').addEventListener('click', () => { AU.init(); AU.click(); startBalance('camera'); });
  $('ctrlBtn').addEventListener('click', () => {
    AU.init();
    AU.click();
    if (save.ctrl === 'tilt') {
      save.ctrl = 'touch';
      TILT.disable();
      persist();
      refreshMenu();
      showToast('Touch controls: tap to drop, drag to steer your head.');
      return;
    }
    TILT.enable().then((ok) => (ok ? TILT.waitLive(1200) : false)).then((live) => {
      if (live) {
        save.ctrl = 'tilt';
        persist();
        refreshMenu();
        showToast('Tilt on! Tower: keep the phone level. Balance: tilt to move your head.', 3800);
      } else {
        TILT.disable();
        showToast("This browser isn't sharing the tilt sensor. Open the game in your phone's browser (Safari or Chrome) to tilt.", 4600);
      }
    });
  });
  $('nextBox').addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); AU.init(); swapPiece(); });
  $('themesBtn').addEventListener('click', openThemes);
  $('themesBack').addEventListener('click', () => { AU.click(); show('menu'); });
  $('themeGrid').addEventListener('click', (e) => {
    const el = e.target.closest('.tcard');
    if (el) pickTheme(el.dataset.id);
  });
  $('muteBtn').addEventListener('click', (e) => { e.stopPropagation(); AU.init(); setMuted(!save.muted); });
  $('muteBtn2').addEventListener('click', () => { AU.init(); setMuted(!save.muted); AU.click(); });
  $('pauseBtn').addEventListener('click', (e) => { e.stopPropagation(); pause(); });
  $('resumeBtn').addEventListener('click', resume);
  $('restartBtn').addEventListener('click', () => begin((c) => startRun(G.kind === 'daily' ? 'daily' : 'play', c)));
  $('quitBtn').addEventListener('click', toMenu);
  $('retryBtn').addEventListener('click', () => begin((c) => startRun(G.kind === 'daily' ? 'daily' : 'play', c)));
  $('menuBtn').addEventListener('click', toMenu);
  $('copyBtn').addEventListener('click', copyResult);

  // ---------- boot ----------
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - last) / 1000;
    last = now;
    if (!(dt > 0)) dt = 0;
    if (dt > 0.05) dt = 0.05;
    if (mode === 'away') return;
    if (mode !== 'paused' && mode !== 'loading') update(dt);
    if (G) draw();
  }

  function boot(data) {
    const had = loadSave();
    if (!had && data && typeof data === 'object') {
      // Storage was empty or blocked: fall back to what the page kept across reloads.
      if (typeof data.best === 'number') save.best = Math.max(save.best, data.best);
      if (typeof data.bbest === 'number') save.bbest = Math.max(save.bbest, data.bbest);
      if (typeof data.muted === 'boolean') save.muted = data.muted;
      if (typeof data.theme === 'string') save.theme = data.theme;
      if (data.daily && typeof data.daily === 'object') save.daily = data.daily;
    }
    try {
      // Carry over a best score from the old stand-alone Head Balance page on the same site.
      const hb = parseInt(localStorage.getItem('hb.best'), 10);
      if (hb > (save.bbest || 0)) save.bbest = hb;
    } catch (e) { /* ignore */ }
    if (save.ctrl !== 'tilt') save.ctrl = 'touch';
    theme = TT.THEME[save.theme] && themeOpen(TT.THEME[save.theme]) ? TT.THEME[save.theme] : TT.THEMES[0];
    document.documentElement.style.setProperty('--sky', theme.sky[0]);
    AU.setMuted(save.muted);
    setMuted(save.muted);
    resize();
    newGame('menu');
    mode = 'menu';
    $('loadMsg').hidden = true;
    $('playBtn').disabled = false;
    $('dailyBtn').disabled = false;
    $('balBtn').disabled = !HB.start;
    $('camBtn').hidden = !(HB.cameraBlockReason && !HB.cameraBlockReason());
    refreshMenu();
    measureMenu();
    if (G) cam.y = camTargetY();
    last = performance.now();
    requestAnimationFrame(frame);
  }

  // What Balance mode (balance.js) uses from the shell.
  TT.app = {
    get save() { return save; },
    get theme() { return theme; },
    persist,
    toast: showToast,
    vib,
    toggleMute() { setMuted(!save.muted); },
    balanceOver(score) {
      const before = openIds();
      if (score > (save.bbest || 0)) save.bbest = score;
      persist();
      return newlyOpen(before).map((t) => t.name);
    },
    balanceExit() {
      AU.init();
      AU.click();
      mode = 'menu';
      newGame('menu');
      show('menu');
      refreshMenu();
      last = performance.now();
    },
  };

  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) {
    try { hot.snapshot(() => ({ best: save.best, bbest: save.bbest, theme: save.theme, muted: save.muted, daily: save.daily })); } catch (e) { /* ignore */ }
  }
  if (hot && hot.ready) hot.ready(boot);
  else boot((hot && hot.data) || {});

  // Debug/testing hook (harmless in production).
  window.__tippy = {
    get G() { return G; }, get mode() { return mode; }, drop, swapPiece, cam, startRun, startBalance,
    // Advance the game by n fixed frames (used by automated tests when rAF is throttled).
    tick(n, dt, each) { for (let i = 0; i < n; i++) { if (each) each(); if (mode !== 'paused') update(dt || 1 / 60); } draw(); },
  };
})();
