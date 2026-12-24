// Tippy Tower - Balance mode (ported from Head Balance): keep a stack on a tray on your head.
// Runs on its own canvas inside the Tippy Tower page; game.js starts and stops it.
{
'use strict';
const HB = window.HB, ITEMS = HB.ITEMS, sfx = HB.sfx, rr = HB.rr;
const $ = id => document.getElementById(id);
const stage = $('bStage'), cvs = $('bGame'), ctx = cvs.getContext('2d'), video = $('bCam');
const APP = () => window.TT && window.TT.app;
const TILT = () => window.TT && window.TT.tilt;
const pl = window.planck;

const INK = '#2A1433', PINK = '#FF3D6E', CREAM = '#FFF6E0', SUN = '#FFC83D', TRAYC = '#3D7BF7';
const SKIN = '#FFC49A', HAIR = '#4A2350';
const VIEW_H = 13, TOUCH_Y = 4.2, GRAV = -11, DT = 1 / 60, LIVES = 3;
const BASE = ['book', 'pizza', 'mug', 'cake'];
const UNLOCKS = [{ type: 'fish', at: 4 }, { type: 'jelly', at: 7 }, { type: 'cat', at: 10 }, { type: 'anvil', at: 13 }, { type: 'melon', at: 16 }];
const WIND_AT = 19;
const WEIGHT = { book: 3, pizza: 2.2, mug: 1.4, cake: 2, fish: 2, jelly: 1.8, cat: 1.6, anvil: 1.3, melon: 1.1 };
const TRAY = [[-1.0, -0.2], [1.0, -0.2], [1.08, -0.1], [1.05, 0], [-1.05, 0], [-1.08, -0.1]];

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[(Math.random() * a.length) | 0];
const ease = (k, dt) => 1 - Math.exp(-k * dt);
const V = (x, y) => new pl.Vec2(x, y);


// ---------------------------------------------------------------- state
let W = 1, H = 1, DPR = 1, S = 40, FL = 0, zoom = 1, safeTop = 0;
let mode = 'touch', state = 'menu', prevState = 'play';
let world = null, head = null;
let items = [], hover = null, parts = [], texts = [], banners = [];
let score = 0, lives = LIVES, runT = 0, clock = 0, lastRelease = 0;
let stackTop = 0, stackCount = 0, stackMax = 0, history = [], scoredTypes = [];
let unlocked = new Set(BASE), pendingType = null, windOn = false;
let wind = { phase: 'idle', t: 0, next: 0, dir: 1 };
let lastStrikeT = -9, shake = 0, flash = 0, flashCol = '#fff', danger = 0, dangerPeakT = -9, lastDropT = -9, tickT = 0;
let heartPop = [0, 0, 0], scorePop = 0, timeScale = 1, endT = 0, countT = 0, countShown = 0;
let best = 0, prevBest = 0, beatBest = false, newThemes = [];
let attractReset = -1, torsoX = 0, idCounter = 1, faceHold = false;
const mood = { kind: 'happy', t: 0, blink: 2.5 };
const ctl = { tx: 0, sx: 0, lean: 0, tilt: 0, cx: 0, cy: TOUCH_Y, ca: 0, keys: {} };
const face = { found: false, x: 0, y: 0, a: 0, seen: -1e9 };
const fx = new HB.OneEuro(1.4, 0.35), fy = new HB.OneEuro(1.4, 0.35), fa = new HB.OneEuro(1.2, 0.6);
let faceWs = [], scaleLocked = false;
let tracker = null, camToken = 0;
let backdrop = null;


// ---------------------------------------------------------------- view mapping
const bx = x => W / 2 + x * S;
const by = y => H - FL - y * S;
const ZY = () => H - FL;
const VH = () => (H - FL) / S;
const halfVisW = () => (W / 2) / (S * zoom);
function worldFromBase(px, py) { return [(px - W / 2) / S, (H - FL - py) / S]; }
function worldFromScreen(px, py) { return worldFromBase(W / 2 + (px - W / 2) / zoom, ZY() + (py - ZY()) / zoom); }
function toScreen(x, y) { return [W / 2 + (bx(x) - W / 2) * zoom, ZY() + (by(y) - ZY()) * zoom]; }

function layoutScale() {
  if (mode === 'camera') { FL = 0; if (!scaleLocked && !faceWs.length) S = H / 14; }
  else { FL = Math.round(H * 0.07); S = (H - FL) / VIEW_H; }
}

function resize() {
  const r = stage.getBoundingClientRect();
  W = Math.max(1, r.width); H = Math.max(1, r.height);
  DPR = Math.min(2, window.devicePixelRatio || 1);
  cvs.width = Math.round(W * DPR); cvs.height = Math.round(H * DPR);
  safeTop = Math.max(0, (parseFloat(getComputedStyle($('bBtns')).top) || 10) - 10);
  layoutScale();
  backdrop = null;
}

// ---------------------------------------------------------------- physics
function makeWorld() {
  world = new pl.World({ gravity: V(0, GRAV) });
  const g = world.createBody({ type: 'static' });
  g.setUserData({ kind: 'ground' });
  g.createFixture({ shape: new pl.Edge(V(-80, 0), V(80, 0)), friction: 0.8 });
  head = world.createBody({ type: 'kinematic', position: V(0, TOUCH_Y) });
  head.setUserData({ kind: 'head' });
  head.createFixture({ shape: new pl.Polygon(TRAY.map(p => V(p[0], p[1]))), friction: 1.2, restitution: 0 });
  world.on('begin-contact', onContact);
}

function onContact(c) {
  const A = c.getFixtureA().getBody(), B = c.getFixtureB().getBody();
  const a = A.getUserData(), b = B.getUserData();
  if (!a || !b) return;
  const wm = c.getWorldManifold(null);
  const p = wm && wm.points && wm.points[0];
  side(a, b, A, B, p); side(b, a, B, A, p);
}
function side(me, other, MB, OB, p) {
  if (me.kind !== 'item') return;
  const it = me.item;
  if (it.dead) return;
  if (other.kind === 'ground') { it.hitGround = true; return; }
  const pt = p ? V(p.x, p.y) : MB.getPosition();
  const va = MB.getLinearVelocityFromWorldPoint(pt), vb = OB.getLinearVelocityFromWorldPoint(pt);
  const sp = Math.hypot(va.x - vb.x, va.y - vb.y);
  const onStack = other.kind === 'head' || (other.kind === 'item' && other.item.landed);
  if (!it.landed && onStack) {
    it.landed = true; it.landT = clock;
    MB.setAngularDamping((it.def.angDamp || 0.1) + 0.6); MB.setLinearDamping(0.12);
    impact(it, sp, pt, true, OB);
  } else if (sp > 1.3 && clock - it.lastHit > 0.14) impact(it, sp, pt, false, OB);
}

function impact(it, sp, pt, first, other) {
  it.lastHit = clock;
  if (state === 'menu') return;
  sfx.land(it.def.sound, sp);
  it.sq = Math.max(it.sq, Math.min(1, sp / 7) * (first ? 1 : 0.6)); it.sqPh = 0;
  const n = Math.min(8, 2 + (sp * 0.8) | 0);
  for (let i = 0; i < n; i++) parts.push({ k: 'dust', x: pt.x + rnd(-0.3, 0.3), y: pt.y, vx: rnd(-1.2, 1.2), vy: rnd(0.2, 0.9), life: 0, max: rnd(0.35, 0.6), r: rnd(0.08, 0.16) });
  if (first && state === 'play') {
    if (it.def.density > 2) shake = Math.max(shake, 0.45);
    const off = Math.abs(it.body.getPosition().x - other.getPosition().x);
    if (off < 0.1 && sp > 1 && other.getUserData().kind === "item") {
      texts.push({ s: 'Perfect!', x: pt.x, y: pt.y + 0.6, t: 0, col: SUN, size: 26 });
      sparkle(pt.x, pt.y + 0.2, 6);
    }
  }
}

function createItem(type, x, y, angle, color) {
  const d = ITEMS[type];
  const b = world.createBody({ type: 'dynamic', position: V(x, y), angle: angle || 0, allowSleep: false, angularDamping: d.angDamp || 0.1, linearDamping: 0.02 });
  let shape;
  if (d.shape === 'circle') shape = new pl.Circle(d.r);
  else if (d.shape === 'poly') shape = new pl.Polygon(d.verts.map(v => V(v[0], v[1])));
  else shape = new pl.Box(d.hw, d.hh);
  b.createFixture({ shape, density: d.density, friction: d.friction, restitution: d.rest });
  const it = { id: idCounter++, type, def: d, body: b, color: color || pick(d.colors), landed: false, scored: false, dead: false, hitGround: false,
    calm: 0, sq: 0, sqPh: 0, lastHit: -9, landT: 0, wig: 0, wigNext: rnd(2, 4) };
  b.setUserData({ kind: 'item', item: it });
  items.push(it);
  return it;
}

function clearItems() {
  for (const it of items) if (!it.dead) { try { world.destroyBody(it.body); } catch (e) { /* already gone */ } }
  items = []; hover = null;
}

function stepWorld(dt) {
  driveHead(dt);
  for (const it of items) {
    if (it.dead) continue;
    if (it.type === 'cat' && it.landed && state === 'play') {
      it.wigNext -= dt;
      if (it.wigNext <= 0) {
        it.wigNext = rnd(2.4, 4.6); it.wig = 1;
        const m = it.body.getMass(), dir = Math.random() < 0.5 ? -1 : 1;
        it.body.applyLinearImpulse(V(dir * m * 0.5, m * 1.3), it.body.getWorldPoint(V(dir * 0.25, 0)), true);
        sfx.meow(0.6);
        const p = it.body.getPosition();
        texts.push({ s: 'mrrp', x: p.x, y: p.y + 0.6, t: 0, col: CREAM, size: 18 });
      }
    }
    if (wind.phase === 'blow') it.body.applyForceToCenter(V(wind.dir * windAcc() * it.body.getMass(), 0), true);
  }
  world.step(dt, 10, 4);
  clock += dt;
  postStep(dt);
}

function postStep(dt) {
  const hp = head.getPosition(), hv = head.getLinearVelocity(), hw = head.getAngularVelocity();
  const lim = halfVisW() + 1.5;
  for (const it of items) {
    if (it.dead) continue;
    const p = it.body.getPosition();
    const out = Math.abs(p.x) > lim || p.y < -2;
    if (it.hitGround || out) { dropItem(it, out && !it.hitGround); continue; }
    if (it.landed && !it.scored && state === 'play') {
      const v = it.body.getLinearVelocity();
      const rel = Math.hypot(v.x - hv.x, v.y - hv.y), w = Math.abs(it.body.getAngularVelocity() - hw);
      if (rel < 0.7 && w < 1.6 && p.y > hp.y - 0.05) { it.calm += dt; if (it.calm > 0.45) scoreItem(it); }
      else it.calm = 0;
    }
  }
  if (items.some(i => i.dead)) items = items.filter(i => !i.dead);
}

function windAcc() { return 1.5 + Math.min(1, Math.max(0, score - WIND_AT) * 0.05); }

// ---------------------------------------------------------------- head control
function driveHead(dt) {
  let tx, ty, ta;
  const lim = Math.max(0.5, halfVisW() - (mode === 'camera' ? 0.9 : 1.25));
  if (mode === 'camera' && state !== 'menu') {
    ctl.cx += (face.x - ctl.cx) * ease(26, dt);
    ctl.cy += (face.y - ctl.cy) * ease(26, dt);
    ctl.ca += (face.a - ctl.ca) * ease(26, dt);
    tx = ctl.cx; ty = clamp(ctl.cy, 1, VH() * 1.3); ta = clamp(ctl.ca, -0.7, 0.7);
  } else {
    if (state === 'menu') {
      ctl.tx = Math.sin(clock * 0.55) * 0.55 + Math.sin(clock * 1.3) * 0.15;
    } else if (mode === 'tilt' && TILT() && TILT().live) {
      // Roll the phone to slide your head: about 22 degrees reaches the edge.
      ctl.tx = clamp(TILT().angle / 0.38, -1, 1) * lim;
    } else {
      const k = ctl.keys, dir = (k.right ? 1 : 0) - (k.left ? 1 : 0);
      if (dir) ctl.tx += dir * 7 * dt;
    }
    const td = (ctl.keys.tiltR ? 1 : 0) - (ctl.keys.tiltL ? 1 : 0);
    ctl.tilt += (-td * 0.42 - ctl.tilt) * ease(8, dt);
    ctl.tx = clamp(ctl.tx, -lim, lim);
    ctl.sx += (ctl.tx - ctl.sx) * ease(14, dt);
    const off = ctl.tx - ctl.sx;
    ctl.lean += (clamp(-off * 0.3, -0.4, 0.4) - ctl.lean) * ease(10, dt);
    tx = ctl.sx; ty = TOUCH_Y; ta = ctl.lean + ctl.tilt;
  }
  tx = clamp(tx, -lim, lim);
  const p = head.getPosition(), a = head.getAngle();
  head.setLinearVelocity(V(clamp((tx - p.x) / dt, -20, 20), clamp((ty - p.y) / dt, -16, 16)));
  head.setAngularVelocity(clamp((ta - a) / dt, -9, 9));
}

// ---------------------------------------------------------------- spawning & rules
const interval = () => Math.max(0.85, 1.55 - score * 0.035);
const spread = () => Math.min(1.5, 0.15 + score * 0.06);
const hoverDur = () => Math.max(0.45, 0.8 - score * 0.015);

function hoverY() {
  const top = worldFromScreen(0, H * 0.25)[1];
  return Math.max(stackTop + 1.4, Math.min(top, stackTop + 2.5));
}

function pickType() {
  if (pendingType) { const t = pendingType; pendingType = null; return t; }
  const pool = [...unlocked];
  let tot = 0; for (const t of pool) tot += WEIGHT[t];
  const n = history.length;
  for (let tries = 0; tries < 6; tries++) {
    let r = Math.random() * tot, chosen = pool[0];
    for (const t of pool) { r -= WEIGHT[t]; if (r <= 0) { chosen = t; break; } }
    const triple = n >= 2 && history[n - 1] === chosen && history[n - 2] === chosen;
    const hard = ['anvil', 'melon'].includes(chosen) && ['anvil', 'melon'].includes(history[n - 1]);
    if (!triple && !hard) return chosen;
  }
  return 'book';
}

function spawnHover() {
  const isNew = !!pendingType;
  const type = pickType(), d = ITEMS[type];
  const lim = Math.max(0.2, (W / 2) / S - d.hw - 0.3);
  const hx = head.getPosition().x;
  const x = clamp(hx * 0.6 + rnd(-1, 1) * spread(), -lim, lim);
  hover = { sq: 0, sqPh: 0, type, def: d, x, t: 0, dur: hoverDur() + (isNew ? 0.5 : 0), color: pick(d.colors), id: idCounter++, landed: false, wig: 0, isNew,
    angle: score >= 12 && d.shape !== 'circle' ? rnd(-0.3, 0.3) : 0 };
  history.push(type);
  sfx.pop();
}

function release() {
  const it = createItem(hover.type, hover.x, hoverY(), hover.angle, hover.color);
  it.body.setLinearVelocity(V(0, -1.5));
  lastRelease = runT; hover = null;
}

function updateSpawner(dt) {
  if (hover) { hover.t += dt; if (hover.t >= hover.dur) release(); return; }
  const since = runT - lastRelease, iv = interval();
  const last = items[items.length - 1];
  const busy = last && !last.landed && since < iv * 1.8;
  if (since >= iv && !busy) spawnHover();
}

function updateWind(dt) {
  if (!windOn) return;
  wind.t += dt;
  if (wind.phase === 'idle' && wind.t >= wind.next) { wind.phase = 'warn'; wind.t = 0; wind.dir = Math.random() < 0.5 ? -1 : 1; sfx.tick(); }
  else if (wind.phase === 'warn' && wind.t >= 1.3) { wind.phase = 'blow'; wind.t = 0; sfx.whoosh(1.7); }
  else if (wind.phase === 'blow' && wind.t >= 1.6) { wind.phase = 'idle'; wind.t = 0; wind.next = rnd(6, 10); }
}

function scoreItem(it) {
  it.scored = true; score++; scoredTypes.push(it.type);
  const p = it.body.getPosition();
  sfx.ding(score - 1);
  sparkle(p.x, p.y, 5);
  texts.push({ s: '+1', x: p.x, y: p.y + it.def.hh + 0.35, t: 0, col: '#fff', size: 30 });
  scorePop = 1; setMood('grin', 0.5);
  if (APP()) APP().vib(12);
  if (!beatBest && best > 0 && score > best) {
    beatBest = true; showBanner('New best!', 'Keep going'); sfx.best(); confetti(36);
  }
  for (const u of UNLOCKS) {
    if (score >= u.at && !unlocked.has(u.type)) {
      unlocked.add(u.type); pendingType = u.type;
      showBanner('New: ' + ITEMS[u.type].name, ITEMS[u.type].trait, u.type); sfx.unlock();
      break;
    }
  }
  if (!windOn && score >= WIND_AT) {
    windOn = true; wind = { phase: 'idle', t: 0, next: 2.5, dir: 1 };
    showBanner('Wind!', 'Watch for the arrows');
  }
}

function dropItem(it, offscreen) {
  it.dead = true;
  const p = it.body.getPosition();
  const hw = halfVisW();
  const x = clamp(p.x, -hw + 0.3, hw - 0.3), y = Math.max(0.15, p.y);
  try { world.destroyBody(it.body); } catch (e) { /* ignore */ }
  if (state === 'menu') { if (attractReset < 0) attractReset = 1.2; return; }
  shards(x, y, it.color, offscreen ? 6 : 14);
  sfx.crash();
  shake = Math.max(shake, state === 'play' ? 0.7 : 0.3);
  if (state === 'play') {
    const strike = clock - lastStrikeT > 1.2;
    if (strike) { lives = Math.max(0, lives - 1); heartPop[lives] = 1; lastStrikeT = clock; }
    flash = 0.45; flashCol = PINK; lastDropT = clock;
    if (APP()) APP().vib(strike ? [50, 30, 80] : 30);
    setMood('ouch', 0.9);
    texts.push({ s: offscreen ? 'Gone!' : 'Smash!', x, y: y + 0.9, t: 0, col: PINK, size: 30 });
    if (lives <= 0) beginEnding();
  }
}

function measureStack() {
  const hy = head.getPosition().y;
  let top = hy, n = 0;
  for (const it of items) {
    if (!it.landed || it.dead) continue;
    if (it.body.getPosition().y < hy - 0.3) continue;
    const ab = it.body.getFixtureList().getAABB(0);
    if (ab.upperBound.y > top) top = ab.upperBound.y;
    if (it.scored) n++;
  }
  stackTop = top; stackCount = n;
  if (state === 'play') stackMax = Math.max(stackMax, n);
}

function updateDanger(dt) {
  let d = 0;
  const hv = head.getLinearVelocity(), hw = head.getAngularVelocity();
  for (const it of items) {
    if (!it.landed || it.dead || clock - it.landT < 0.35) continue;
    const v = it.body.getLinearVelocity();
    const rel = Math.hypot(v.x - hv.x, v.y - hv.y), w = Math.abs(it.body.getAngularVelocity() - hw);
    const k = it.def.rest > 0.5 ? 0.5 : 1;
    d = Math.max(d, (rel * 0.3 + w * 0.14 - 0.12) * k);
  }
  d = clamp(d, 0, 1);
  danger += (d - danger) * ease(d > danger ? 12 : 3, dt);
  if (state !== 'play') return;
  if (danger > 0.65) dangerPeakT = clock;
  if (dangerPeakT > 0) {
    if (danger < 0.15 && lastDropT < dangerPeakT && clock - dangerPeakT < 2.2) {
      const p = head.getPosition();
      texts.push({ s: 'Nice save!', x: p.x, y: stackTop + 0.8, t: 0, col: '#7CF0C8', size: 28 });
      sfx.save(); dangerPeakT = -9;
    } else if (clock - dangerPeakT >= 2.2) dangerPeakT = -9;
  }
  tickT -= dt;
  if (danger > 0.6 && tickT <= 0) { sfx.tick(); tickT = 0.45; }
}

// ---------------------------------------------------------------- particles & feedback
function sparkle(x, y, n) {
  for (let i = 0; i < n; i++) parts.push({ k: 'spark', x, y, vx: rnd(-2.5, 2.5), vy: rnd(1, 3.5), life: 0, max: rnd(0.5, 0.8), r: rnd(0.1, 0.18), rot: rnd(0, 6), vr: rnd(-6, 6) });
}
function shards(x, y, col, n) {
  for (let i = 0; i < n; i++) parts.push({ k: 'shard', x: x + rnd(-0.3, 0.3), y: y + rnd(0, 0.3), vx: rnd(-4, 4), vy: rnd(2, 6.5), life: 0, max: rnd(0.9, 1.4), r: rnd(0.08, 0.2), rot: rnd(0, 6), vr: rnd(-12, 12), col });
  for (let i = 0; i < 6; i++) parts.push({ k: 'dust', x: x + rnd(-0.4, 0.4), y, vx: rnd(-1.5, 1.5), vy: rnd(0.3, 1.2), life: 0, max: rnd(0.4, 0.7), r: rnd(0.15, 0.28) });
}
function confetti(n) {
  const cols = [PINK, TRAYC, SUN, '#19A58F', '#fff'];
  const top = worldFromScreen(0, 0)[1], hw = halfVisW();
  for (let i = 0; i < n; i++) parts.push({ k: 'conf', x: rnd(-hw, hw), y: top + rnd(0, 1), vx: rnd(-1, 1), vy: rnd(-1, 0), life: 0, max: rnd(1.6, 2.6), r: rnd(0.08, 0.14), rot: rnd(0, 6), vr: rnd(-8, 8), col: pick(cols) });
}
function setMood(kind, t) { mood.kind = kind; mood.t = t; }
function showBanner(text, sub, icon) { banners.push({ text, sub: sub || '', icon: icon || null, t: 0 }); }

function updateParts(dt) {
  for (const p of parts) {
    p.life += dt;
    if (p.k === 'dust') { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.94; }
    else {
      const g = p.k === 'conf' ? -2 : p.k === 'spark' ? -5 : -14;
      p.vy += g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      if (p.k === 'conf') p.vx += Math.sin(p.life * 6 + p.rot) * dt * 2;
      if (p.k === 'shard' && p.y < p.r * 0.5 && p.vy < 0) { p.y = p.r * 0.5; p.vy *= -0.35; p.vx *= 0.7; p.vr *= 0.6; }
    }
  }
  parts = parts.filter(p => p.life < p.max);
  if (parts.length > 400) parts.splice(0, parts.length - 400);
  for (const t of texts) { t.t += dt; t.y += dt * 0.9; }
  texts = texts.filter(t => t.t < 1.1);
}

// ---------------------------------------------------------------- game flow
function resetWorld() {
  clearItems(); parts = []; texts = []; banners = [];
  head.setTransform(V(0, TOUCH_Y), 0);
  head.setLinearVelocity(V(0, 0)); head.setAngularVelocity(0);
  ctl.tx = ctl.sx = ctl.lean = ctl.tilt = 0; torsoX = 0;
  zoom = 1; danger = 0; shake = 0; flash = 0; timeScale = 1;
}

function buildAttract() {
  mode = 'touch'; layoutScale();
  resetWorld();
  let y = TOUCH_Y;
  for (const t of ['pizza', 'cake', 'cat']) {
    const d = ITEMS[t];
    const it = createItem(t, rnd(-0.05, 0.05), y + d.hh + 0.01, 0);
    it.landed = true; it.scored = true; it.landT = -9;
    y += d.hh * 2 + 0.02;
  }
  attractReset = -1;
}

function startRun(m) {
  camToken++;
  mode = m;
  stage.classList.toggle('cam', m === 'camera');
  scaleLocked = false; faceWs = [];
  layoutScale();
  resetWorld();
  score = 0; lives = LIVES; runT = 0; lastRelease = -interval() + 0.7;
  unlocked = new Set(BASE); pendingType = null; windOn = false; wind = { phase: 'idle', t: 0, next: 0, dir: 1 };
  history = []; scoredTypes = []; stackMax = 0; beatBest = false; heartPop = [0, 0, 0]; dangerPeakT = -9; lastDropT = -9; lastStrikeT = -9;
  setMood('happy', 0); faceHold = false; newThemes = [];
  if (m === 'tilt' && TILT()) TILT().calibrate();
  showOverlay(null);
  $('bPausebtn').hidden = false;
  $('bCopytext').hidden = true;
  if (m === 'camera') {
    state = 'count'; countT = 3; countShown = 0;
    ctl.cx = face.x; ctl.cy = face.y; ctl.ca = face.a;
    $('bFacecancel').hidden = false;
    $('bRecbtn').hidden = !recSupported();
    if (rec.on) recStart();
  } else {
    state = 'play';
    if (m === 'tilt') texts.push({ s: 'Tilt to move!', x: 0, y: TOUCH_Y + 3, t: 0, col: SUN, size: 34 });
    $('bFacecancel').hidden = true;
    $('bRecbtn').hidden = true;
    if (tracker) tracker.stop();
  }
}

function startPlay() {
  state = 'play'; scaleLocked = true;
  $('bFacecancel').hidden = true;
  sfx.beep(true);
  texts.push({ s: 'Go!', x: head.getPosition().x, y: head.getPosition().y + 2, t: 0, col: SUN, size: 44 });
}

function beginEnding() {
  state = 'ending'; endT = 0; timeScale = 0.3; hover = null;
  prevBest = best;
  if (score > best) { best = score; }
  if (APP()) newThemes = APP().balanceOver(score);
}

function showOver() {
  state = 'over'; timeScale = 1;
  sfx.over();
  const isBest = score > prevBest && score > 0;
  if (isBest) { sfx.best(); confetti(50); }
  $('bOvertitle').textContent = score >= 15 ? 'What a tower!' : pick(['Toppled!', 'Timber!', 'Splat!']);
  $('bOverscore').textContent = String(score);
  $('bOversub').textContent = score === 1 ? 'thing balanced' : 'things balanced';
  $('bNewbest').hidden = !isBest;
  $('bOverstats').textContent = 'Tallest stack ' + stackMax + ' · Best ' + best + ' · ' + Math.round(runT) + 's';
  const um = $('bUnlock');
  um.hidden = !newThemes.length;
  um.textContent = newThemes.length ? 'New theme unlocked: ' + newThemes.join(', ') : '';
  if (isBest && APP()) APP().vib([30, 40, 30, 40, 60]);
  $('bCopytext').hidden = true;
  $('bPausebtn').hidden = true;
  $('bFacecancel').hidden = true;
  showOverlay('over');
  if (rec.mr) setTimeout(recStop, 1500);
  setTimeout(() => { if (state === 'over') try { $('bAgain').focus({ preventScroll: true }); } catch (e) { /* ignore */ } }, 50);
}

function goMenu() {
  camToken++;
  if (tracker) tracker.stop();
  recClear();
  mode = 'touch'; stage.classList.remove('cam');
  state = 'menu';
  $('bPausebtn').hidden = true; $('bRecbtn').hidden = true; $('bFacecancel').hidden = true;
  buildAttract();
  showOverlay(null);
  stopLoop();
  stage.hidden = true;
  sfx.suspend();
  if (APP()) APP().balanceExit();
}

function pause() {
  if (state !== 'play' && state !== 'count') return;
  prevState = state; state = 'paused';
  showOverlay('paused');
  try { $('bResume').focus({ preventScroll: true }); } catch (e) { /* ignore */ }
}
function resume() {
  if (state !== 'paused') return;
  state = prevState; showOverlay(null);
}

// ---------------------------------------------------------------- camera mode
function camFit() {
  const vw = video.videoWidth || 640, vh = video.videoHeight || 480;
  const sc = Math.max(W / vw, H / vh);
  return { vw, vh, sc, ox: (W - vw * sc) / 2, oy: (H - vh * sc) / 2 };
}
const camLive = () => mode === 'camera' && tracker && tracker.live;

function median(a) { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; }

function updateFace(now) {
  const lms = tracker.detect(now);
  if (!tracker.fresh) return;
  if (!lms) { face.found = false; return; }
  const f = camFit();
  const P = i => [f.ox + (1 - lms[i].x) * f.vw * f.sc, f.oy + lms[i].y * f.vh * f.sc];
  const e1 = P(33), e2 = P(263);
  let ex = e2[0] - e1[0], ey = e2[1] - e1[1];
  if (ex < 0) { ex = -ex; ey = -ey; }
  const roll = -Math.atan2(ey, ex);
  const F = P(10), C = P(152);
  const ux = F[0] - C[0], uy = F[1] - C[1], fh = Math.hypot(ux, uy) || 1;
  const top = [F[0] + ux * 0.3, F[1] + uy * 0.3];
  const L = P(234), R = P(454), fw = Math.hypot(R[0] - L[0], R[1] - L[1]);
  if (!scaleLocked) {
    faceWs.push(fw); if (faceWs.length > 30) faceWs.shift();
    S = clamp(median(faceWs) / 2.3, H / 24, H / 7);
  }
  const w = worldFromBase(top[0], top[1]);
  const t = now / 1000;
  if (!face.found) { fx.reset(); fy.reset(); fa.reset(); }
  face.x = fx.filter(w[0] - Math.sin(roll) * 0.15, t);
  face.y = fy.filter(w[1] + Math.cos(roll) * 0.15, t);
  face.a = fa.filter(roll, t);
  face.found = true; face.seen = now;
  void fh;
}

function camErrorText(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'Camera access was blocked. Playing with touch instead.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No front camera found. Playing with touch instead.';
  if (n === 'NotReadableError') return 'The camera is busy in another app. Playing with touch instead.';
  return 'The camera did not start. Playing with touch instead.';
}

function setLoad(p, title, msg) {
  $('bLoadbar').style.width = Math.round(clamp(p, 0, 1) * 100) + '%';
  if (title) $('bLoadtitle').textContent = title;
  if (msg) $('bLoadmsg').textContent = msg;
}

async function startCamera() {
  const why = HB.cameraBlockReason();
  if (why) { toast(why + ' Playing with touch.'); startRun('touch'); return; }
  const token = ++camToken;
  state = 'loading';
  showOverlay('loading');
  setLoad(0.02, 'Starting camera', 'Allow camera access when your browser asks.');
  tracker = tracker || new HB.Tracker(video);
  try {
    await tracker.openCamera();
  } catch (e) {
    if (token !== camToken) return;
    tracker.stop(); toast(camErrorText(e)); startRun('touch'); return;
  }
  if (token !== camToken) { tracker.stop(); return; }
  if (!tracker.lm) {
    try {
      await tracker.loadModel((p, label) => { if (token === camToken) setLoad(p, 'Loading face tracker', label); });
    } catch (e) {
      if (token !== camToken) return;
      tracker.stop(); toast("Couldn't load the face tracker. Playing with touch instead."); startRun('touch'); return;
    }
  }
  if (token !== camToken) { tracker.stop(); return; }
  face.found = false; face.seen = -1e9;
  startRun('camera');
}

// ---------------------------------------------------------------- recording (camera mode)
const rec = { on: false, mr: null, chunks: [], url: null, ext: 'webm' };
function recSupported() { return !!(window.MediaRecorder && cvs.captureStream); }
function recStart() {
  recClear();
  try {
    const stream = cvs.captureStream(30);
    const au = sfx.stream();
    if (au) au.getAudioTracks().forEach(t => stream.addTrack(t));
    const type = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t)) || '';
    const mr = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 5e6 } : undefined);
    rec.ext = /mp4/.test(type) ? 'mp4' : 'webm'; rec.chunks = [];
    mr.ondataavailable = e => { if (e.data && e.data.size) rec.chunks.push(e.data); };
    mr.onstop = () => {
      const blob = new Blob(rec.chunks, { type: mr.mimeType || 'video/webm' });
      rec.url = URL.createObjectURL(blob);
      const a = $('bSaveclip'); a.href = rec.url; a.download = 'tippy-balance-' + score + '.' + rec.ext; a.hidden = false;
    };
    mr.start(500); rec.mr = mr;
  } catch (e) { rec.mr = null; toast('Recording is not supported in this browser.'); }
}
function recStop() { if (rec.mr && rec.mr.state !== 'inactive') { try { rec.mr.stop(); } catch (e) { /* ignore */ } } rec.mr = null; }
function recClear() {
  if (rec.mr) { rec.mr.onstop = null; recStop(); }
  if (rec.url) URL.revokeObjectURL(rec.url);
  rec.url = null; $('bSaveclip').hidden = true;
}

// ---------------------------------------------------------------- update
function update(dt, now) {
  const gdt = dt * timeScale;
  if (camLive()) updateFace(now);
  faceHold = camLive() && (state === 'play' || state === 'count') && now - face.seen > 350;

  if (state === 'play' && !faceHold) {
    runT += dt;
    updateSpawner(dt);
    updateWind(dt);
  }
  if (state === 'count' && !faceHold) {
    countT -= dt;
    const c = Math.ceil(countT);
    if (c !== countShown && c > 0) { countShown = c; sfx.beep(false); }
    if (countT <= 0) startPlay();
  }
  if (state === 'ending') {
    endT += dt;
    if (endT > 1.1) showOver();
  }
  if (state === 'menu' && attractReset >= 0) { attractReset -= dt; if (attractReset < 0) buildAttract(); }

  if (head) {
    measureStack();
    updateDanger(dt);
    const zt = clamp(0.74 * VH() / (stackTop + 2.9), 0.3, 1);
    zoom += (zt - zoom) * ease(zt < zoom ? 3 : 1.2, dt);
    torsoX += (head.getPosition().x - torsoX) * ease(9, dt);
  }
  updateParts(gdt);
  for (const it of items) { it.sq *= Math.exp(-gdt * 7); it.sqPh += gdt * 30; it.wig = Math.max(0, it.wig - gdt * 2.5); }
  shake = Math.max(0, shake - dt * 2.2);
  flash = Math.max(0, flash - dt * 1.6);
  scorePop = Math.max(0, scorePop - dt * 4);
  for (let i = 0; i < 3; i++) heartPop[i] = Math.max(0, heartPop[i] - dt * 2);
  if (banners.length) { banners[0].t += dt; if (banners[0].t > 1.8) banners.shift(); }
  mood.t -= dt; if (mood.t <= 0 && mood.kind !== 'happy') mood.kind = 'happy';
  mood.blink -= dt; if (mood.blink < -0.12) mood.blink = rnd(2, 4.5);
}

// ---------------------------------------------------------------- render
function buildBackdrop() {
  const c = document.createElement('canvas');
  c.width = cvs.width; c.height = cvs.height;
  const g = c.getContext('2d');
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  const th = themeNow();
  const lg = g.createLinearGradient(0, 0, 0, H);
  lg.addColorStop(0, th.sky[0]); lg.addColorStop(1, th.sky[1]);
  g.fillStyle = lg; g.fillRect(0, 0, W, H);
  const rg = g.createRadialGradient(W / 2, H * 0.55, 10, W / 2, H * 0.55, Math.max(W, H) * 0.6);
  rg.addColorStop(0, th.night ? 'rgba(255,43,214,.25)' : 'rgba(255,255,255,.45)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg; g.fillRect(0, 0, W, H);
  g.fillStyle = th.night ? 'rgba(43,242,255,.12)' : 'rgba(255,255,255,.28)';
  const step = Math.max(14, W / 26);
  for (let y = step / 2, row = 0; y < H - FL; y += step, row++) {
    for (let x = (row % 2) * step / 2; x < W + step; x += step) {
      const r = step * 0.16 * (0.6 + 0.4 * (y / H));
      g.beginPath(); g.arc(x, y, r, 0, 6.29); g.fill();
    }
  }
  backdrop = c; backdropTheme = themeNow().id;
}
let backdropTheme = '';
function themeNow() { return (APP() && APP().theme) || { id: 'x', sky: ['#5fc2ff', '#d9f3ff'], plinth: ['#ff8fab', '#e86a8a'], frost: '#fff6fa' }; }

function drawFloor() {
  const y0 = H - FL;
  const th = themeNow();
  ctx.fillStyle = th.plinth[1]; ctx.fillRect(0, y0, W, FL);
  ctx.fillStyle = th.plinth[0]; ctx.fillRect(0, y0, W, Math.max(3, FL * 0.12));
  ctx.fillStyle = INK; ctx.fillRect(0, y0 - 1.5, W, 3);
  ctx.strokeStyle = 'rgba(42,20,51,.18)'; ctx.lineWidth = 2;
  for (let x = (W % 60) / 2; x < W; x += 60) { ctx.beginPath(); ctx.moveTo(x, y0 + FL * 0.25); ctx.lineTo(x - 14, H); ctx.stroke(); }
}

function drawCamera() {
  const f = camFit();
  const draw = () => {
    ctx.save(); ctx.translate(f.ox + f.vw * f.sc, f.oy); ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, f.vw * f.sc, f.vh * f.sc); ctx.restore();
  };
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = INK; ctx.fillRect(0, 0, W, H);
  if (zoom < 0.995) { draw(); ctx.fillStyle = 'rgba(42,20,51,.7)'; ctx.fillRect(0, 0, W, H); }
  ctx.setTransform(DPR * zoom, 0, 0, DPR * zoom, DPR * W / 2 * (1 - zoom), DPR * ZY() * (1 - zoom));
  draw();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.22);
  g.addColorStop(0, 'rgba(42,20,51,.45)'); g.addColorStop(1, 'rgba(42,20,51,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H * 0.22);
}

function worldTransform(shx, shy) {
  ctx.setTransform(DPR * zoom, 0, 0, DPR * zoom, DPR * (W / 2 * (1 - zoom) + shx), DPR * (ZY() * (1 - zoom) + shy));
}

function lookTarget() {
  if (hover) return [hover.x, hoverY()];
  let best = null;
  for (const it of items) if (!it.landed && !it.dead) { const p = it.body.getPosition(); if (!best || p.y < best[1]) best = [p.x, p.y]; }
  return best || [head.getPosition().x, stackTop + 2];
}

function drawCharacter(t) {
  const p = head.getPosition(), a = head.getAngle();
  ctx.save();
  ctx.translate(bx(torsoX), by(0)); ctx.scale(S, S);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.strokeStyle = INK;
  const flail = danger * Math.sin(t * 22) * 0.35;
  for (const s of [-1, 1]) {
    const th = 0.5 + s * a * 1.3 + flail * s + Math.sin(t * 2 + s) * 0.04;
    const sx = s * 0.92, sy = -1.45;
    const ex = sx + s * Math.cos(th) * 1.05, ey = sy - Math.sin(th) * 1.05;
    const mx = (sx + ex) / 2 + s * 0.05, my = (sy + ey) / 2 + 0.18;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.lineWidth = 0.42; ctx.strokeStyle = INK; ctx.stroke();
    ctx.lineWidth = 0.28; ctx.strokeStyle = PINK; ctx.stroke();
    ctx.beginPath(); ctx.arc(ex, ey, 0.18, 0, 6.29); ctx.fillStyle = SKIN; ctx.fill(); ctx.lineWidth = 0.07; ctx.strokeStyle = INK; ctx.stroke();
  }
  // neck to the (rotated) head
  const nx = p.x + 2.2 * Math.sin(a) - torsoX, ny = -(p.y - 2.2 * Math.cos(a));
  ctx.beginPath(); ctx.moveTo(0, -1.6); ctx.lineTo(nx, ny);
  ctx.lineWidth = 0.66; ctx.strokeStyle = INK; ctx.stroke();
  ctx.lineWidth = 0.52; ctx.strokeStyle = SKIN; ctx.stroke();
  // torso
  ctx.beginPath();
  ctx.moveTo(-1.08, 0.05); ctx.lineTo(-1.08, -1.35); ctx.quadraticCurveTo(-1.08, -1.78, -0.62, -1.8);
  ctx.lineTo(0.62, -1.8); ctx.quadraticCurveTo(1.08, -1.78, 1.08, -1.35); ctx.lineTo(1.08, 0.05); ctx.closePath();
  ctx.fillStyle = PINK; ctx.fill();
  ctx.save(); ctx.clip(); ctx.fillStyle = CREAM;
  for (const y of [-1.35, -0.85, -0.35]) ctx.fillRect(-1.2, y, 2.4, 0.22);
  ctx.restore();
  ctx.lineWidth = 0.07; ctx.strokeStyle = INK; ctx.stroke();
  ctx.beginPath(); ctx.arc(0, -1.8, 0.34, 0.15, Math.PI - 0.15); ctx.lineWidth = 0.07; ctx.stroke();
  ctx.restore();

  // head (rotates with the tray)
  ctx.save();
  ctx.translate(bx(p.x), by(p.y)); ctx.rotate(-a); ctx.scale(S, S);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.strokeStyle = INK; ctx.lineWidth = 0.07;
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * 1.07, 1.35, 0.24, 0, 6.29); ctx.fillStyle = SKIN; ctx.fill(); ctx.stroke(); }
  ctx.beginPath(); ctx.arc(0, 1.22, 1.1, 0, 6.29); ctx.fillStyle = SKIN; ctx.fill(); ctx.stroke();
  // hair
  ctx.beginPath(); ctx.arc(0, 1.22, 1.1, Math.PI + 0.42, -0.42);
  const ex0 = Math.cos(-0.42) * 1.1, ey0 = 1.22 + Math.sin(-0.42) * 1.1;
  ctx.lineTo(ex0, ey0);
  const sc = 5;
  for (let i = 1; i <= sc; i++) {
    const x = ex0 - (2 * ex0) * i / sc;
    ctx.quadraticCurveTo(x + ex0 / sc, ey0 + 0.32, x, ey0 + (i === sc ? 0 : 0.06));
  }
  ctx.closePath(); ctx.fillStyle = HAIR; ctx.fill(); ctx.stroke();
  // eyes
  const [lx, ly] = lookTarget();
  const hc = [p.x - Math.sin(a) * -1.2, p.y - Math.cos(a) * 1.2];
  let dx = lx - hc[0], dy = ly - hc[1];
  const ca = Math.cos(-a), sa = Math.sin(-a);
  const rx = dx * ca - dy * sa, ry = dx * sa + dy * ca, dl = Math.hypot(rx, ry) || 1;
  const pxo = rx / dl * 0.09, pyo = -ry / dl * 0.09;
  const blink = mood.blink < 0;
  for (const s of [-1, 1]) {
    const exx = s * 0.4, eyy = 1.12;
    if (mood.kind === 'ouch') {
      ctx.beginPath(); ctx.moveTo(exx - 0.16, eyy - 0.12); ctx.lineTo(exx + 0.06 * s, eyy); ctx.lineTo(exx - 0.16, eyy + 0.12);
      if (s < 0) { ctx.beginPath(); ctx.moveTo(exx + 0.16, eyy - 0.12); ctx.lineTo(exx - 0.06, eyy); ctx.lineTo(exx + 0.16, eyy + 0.12); }
      ctx.lineWidth = 0.08; ctx.stroke(); continue;
    }
    if (blink) { ctx.beginPath(); ctx.moveTo(exx - 0.18, eyy); ctx.lineTo(exx + 0.18, eyy); ctx.lineWidth = 0.07; ctx.stroke(); continue; }
    ctx.beginPath(); ctx.ellipse(exx, eyy, 0.21, 0.26, 0, 0, 6.29); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 0.06; ctx.stroke();
    ctx.beginPath(); ctx.arc(exx + pxo, eyy + pyo, 0.1, 0, 6.29); ctx.fillStyle = INK; ctx.fill();
    ctx.beginPath(); ctx.arc(exx + pxo - 0.03, eyy + pyo - 0.04, 0.03, 0, 6.29); ctx.fillStyle = '#fff'; ctx.fill();
  }
  // brows
  const worry = clamp(danger * 1.4, 0, 1);
  ctx.lineWidth = 0.08;
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(s * 0.58, 0.76 + worry * 0.04); ctx.lineTo(s * 0.22, 0.78 - worry * 0.12); ctx.stroke();
  }
  // cheeks + nose
  ctx.fillStyle = 'rgba(255,90,120,.35)';
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 0.68, 1.5, 0.17, 0.1, 0, 0, 6.29); ctx.fill(); }
  ctx.lineWidth = 0.06; ctx.beginPath(); ctx.arc(0, 1.36, 0.08, 0.2, Math.PI - 0.2); ctx.stroke();
  // mouth
  const falling = items.some(i => !i.landed && !i.dead);
  ctx.lineWidth = 0.07;
  if (mood.kind === 'ouch') {
    ctx.beginPath(); ctx.moveTo(-0.28, 1.72);
    for (let i = 1; i <= 4; i++) ctx.lineTo(-0.28 + i * 0.14, 1.72 + (i % 2 ? -0.08 : 0));
    ctx.stroke();
  } else if (mood.kind === 'grin') {
    ctx.beginPath(); ctx.moveTo(-0.3, 1.6); ctx.quadraticCurveTo(0, 2.0, 0.3, 1.6); ctx.closePath();
    ctx.fillStyle = INK; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(0, 1.78, 0.1, 0.06, 0, 0, 6.29); ctx.fillStyle = '#FF7FA3'; ctx.fill();
  } else if (danger > 0.42) {
    ctx.beginPath(); ctx.moveTo(-0.26, 1.7);
    ctx.bezierCurveTo(-0.12, 1.6, -0.06, 1.8, 0, 1.7); ctx.bezierCurveTo(0.06, 1.6, 0.12, 1.8, 0.26, 1.7); ctx.stroke();
  } else if (falling || hover) {
    ctx.beginPath(); ctx.ellipse(0, 1.7, 0.1, 0.13, 0, 0, 6.29); ctx.fillStyle = INK; ctx.fill();
  } else {
    ctx.beginPath(); ctx.arc(0, 1.5, 0.27, 0.35, Math.PI - 0.35); ctx.stroke();
  }
  if (danger > 0.38) {
    const k = (t * 1.6) % 1;
    ctx.globalAlpha = 1 - k;
    ctx.beginPath(); const sx = 1.02, sy = 0.75 + k * 0.5;
    ctx.moveTo(sx, sy - 0.16); ctx.quadraticCurveTo(sx + 0.12, sy, sx, sy + 0.06); ctx.quadraticCurveTo(sx - 0.12, sy, sx, sy - 0.16);
    ctx.fillStyle = '#8FD8FF'; ctx.fill(); ctx.lineWidth = 0.04; ctx.stroke();
    ctx.globalAlpha = 1;
  }
  drawTrayLocal();
  ctx.restore();
}

function drawTrayLocal() {
  ctx.beginPath();
  TRAY.forEach((v, i) => i ? ctx.lineTo(v[0], -v[1]) : ctx.moveTo(v[0], -v[1]));
  ctx.closePath();
  ctx.fillStyle = TRAYC; ctx.fill();
  ctx.lineWidth = 0.07; ctx.strokeStyle = INK; ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(-0.95, 0.03, 1.9, 0.05);
  ctx.fillStyle = CREAM; ctx.fillRect(-0.12, 0.1, 0.24, 0.06);
}

function drawTrayOnly() {
  const p = head.getPosition(), a = head.getAngle();
  ctx.save();
  ctx.translate(bx(p.x), by(p.y)); ctx.rotate(-a); ctx.scale(S, S);
  ctx.fillStyle = 'rgba(0,0,0,.22)';
  ctx.beginPath(); ctx.ellipse(0, 0.3, 0.95, 0.12, 0, 0, 6.29); ctx.fill();
  drawTrayLocal();
  ctx.restore();
}

function drawItem(it, x, y, a, t, alpha) {
  const d = it.def;
  const k = (it.sq || 0) * Math.cos(it.sqPh || 0) * 0.16;
  ctx.save();
  if (alpha !== undefined) ctx.globalAlpha = alpha;
  ctx.translate(bx(x), by(y)); ctx.rotate(-a); ctx.scale(S * (1 + k), S * (1 - k));
  ctx.lineWidth = mode === 'camera' ? 0.075 : 0.065; ctx.strokeStyle = INK; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  d.draw(ctx, it, t);
  ctx.restore();
}

function castDown(x, y0) {
  let hitY = 0, bestF = 2;
  world.rayCast(V(x, y0), V(x, -1), (f, point, normal, fraction) => {
    const ud = f.getBody().getUserData();
    if (ud && ud.kind === 'item' && !ud.item.landed) return -1;
    if (fraction < bestF) { bestF = fraction; hitY = point.y; }
    return fraction;
  });
  return hitY;
}

function drawHover(t) {
  const h = hover, d = h.def;
  const y = hoverY() + Math.sin(t * 7) * 0.05;
  const hitY = castDown(h.x, y - d.hh - 0.05);
  const cam = mode === 'camera';
  ctx.save();
  ctx.setLineDash([0.18 * S, 0.14 * S]); ctx.lineDashOffset = -t * 40;
  ctx.lineWidth = Math.max(2, 0.05 * S); ctx.strokeStyle = cam ? 'rgba(255,255,255,.85)' : 'rgba(42,20,51,.45)';
  ctx.beginPath(); ctx.moveTo(bx(h.x), by(y - d.hh - 0.1)); ctx.lineTo(bx(h.x), by(hitY + 0.05)); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = cam ? 'rgba(255,255,255,.5)' : 'rgba(42,20,51,.22)';
  ctx.beginPath(); ctx.ellipse(bx(h.x), by(hitY), d.hw * S * 0.9, 0.09 * S, 0, 0, 6.29); ctx.fill();
  ctx.restore();
  const pop = Math.min(1, h.t / 0.18);
  const s = pop < 1 ? 0.3 + 0.7 * pop + Math.sin(pop * Math.PI) * 0.2 : 1;
  ctx.save();
  ctx.translate(bx(h.x), by(y)); ctx.scale(s, s); ctx.translate(-bx(h.x), -by(y));
  drawItem(h, h.x, y, h.angle, t);
  ctx.restore();
  const label = h.isNew ? 'New · ' + (d.trait || d.name) : d.trait;
  if (label) {
    const [sx, sy] = [bx(h.x), by(y + d.hh + 0.38)];
    ctx.save();
    ctx.font = '700 ' + Math.max(13, 0.3 * S) + 'px Fredoka, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width + 0.36 * S, th = Math.max(20, 0.46 * S);
    rr(ctx, sx - tw / 2, sy - th / 2, tw, th, th / 2);
    ctx.fillStyle = h.isNew ? PINK : INK; ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(label, sx, sy + 1);
    ctx.restore();
  }
}

function drawParts() {
  for (const p of parts) {
    const k = p.life / p.max;
    ctx.save();
    ctx.translate(bx(p.x), by(p.y)); ctx.scale(S, S);
    if (p.k === 'dust') {
      ctx.globalAlpha = (1 - k) * 0.7; ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(0, 0, p.r * (1 + k * 1.5), 0, 6.29); ctx.fill();
    } else if (p.k === 'spark') {
      ctx.globalAlpha = 1 - k * k; ctx.rotate(p.rot); ctx.fillStyle = k < 0.5 ? '#fff' : SUN;
      star(p.r);
    } else {
      ctx.globalAlpha = k > 0.75 ? (1 - k) * 4 : 1; ctx.rotate(p.rot);
      ctx.fillStyle = p.col;
      if (p.k === 'shard') {
        ctx.beginPath(); ctx.moveTo(-p.r, -p.r * 0.5); ctx.lineTo(p.r, -p.r * 0.7); ctx.lineTo(p.r * 0.3, p.r * 0.7); ctx.closePath();
        ctx.fill(); ctx.lineWidth = 0.035; ctx.strokeStyle = INK; ctx.stroke();
      } else { ctx.fillRect(-p.r, -p.r * 0.5, p.r * 2, p.r); }
    }
    ctx.restore();
  }
}
function star(r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) { const rad = i % 2 ? r * 0.42 : r, an = i * Math.PI / 5 - Math.PI / 2; ctx.lineTo(Math.cos(an) * rad, Math.sin(an) * rad); }
  ctx.closePath(); ctx.fill();
}

function outlined(text, x, y, size, fill, lw) {
  ctx.font = '700 ' + size + 'px Fredoka, sans-serif';
  ctx.lineJoin = 'round'; ctx.lineWidth = lw || Math.max(4, size * 0.16); ctx.strokeStyle = INK;
  ctx.strokeText(text, x, y); ctx.fillStyle = fill; ctx.fillText(text, x, y);
}

function heart(x, y, s, full) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.35);
  ctx.bezierCurveTo(x - s * 0.1, y - s * 0.05, x - s * 0.55, y - s * 0.05, x - s * 0.5, y - s * 0.3);
  ctx.bezierCurveTo(x - s * 0.45, y - s * 0.6, x - s * 0.05, y - s * 0.55, x, y - s * 0.28);
  ctx.bezierCurveTo(x + s * 0.05, y - s * 0.55, x + s * 0.45, y - s * 0.6, x + s * 0.5, y - s * 0.3);
  ctx.bezierCurveTo(x + s * 0.55, y - s * 0.05, x + s * 0.1, y - s * 0.05, x, y + s * 0.35);
  ctx.closePath();
  ctx.fillStyle = full ? PINK : 'rgba(255,246,224,.55)'; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke();
}

function drawHUD(t) {
  const u = Math.min(W, H * 0.62) / 400;
  const top = safeTop;
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  // danger vignette + flash
  if (danger > 0.05 && state === 'play') {
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    g.addColorStop(0, 'rgba(255,61,110,0)'); g.addColorStop(1, 'rgba(255,61,110,' + (0.45 * danger * (0.8 + 0.2 * Math.sin(t * 14))) + ')');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  if (flash > 0) { ctx.globalAlpha = flash * 0.6; ctx.fillStyle = flashCol; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }

  if (state === 'menu') return;
  const showScore = state !== 'over';
  // watermark + score
  ctx.font = '700 ' + Math.round(13 * u + 2) + 'px Fredoka, sans-serif';
  const lightTxt = mode === 'camera' || themeNow().night;
  ctx.fillStyle = lightTxt ? 'rgba(255,255,255,.85)' : 'rgba(42,20,51,.55)';
  ctx.fillText(mode === 'tilt' ? 'BALANCE · TILT' : 'BALANCE', W / 2, top + 22);
  const ss = Math.round(64 * u + 10) * (1 + scorePop * 0.25);
  if (showScore) outlined(String(score), W / 2, top + 26 + ss * 0.92, ss, mode === 'camera' ? '#fff' : CREAM);
  ctx.font = '600 ' + Math.round(12 * u + 3) + 'px Fredoka, sans-serif';
  ctx.fillStyle = lightTxt ? '#fff' : INK;
  if (showScore) ctx.fillText(best > 0 ? 'best ' + Math.max(best, score) : 'balanced', W / 2, top + 26 + ss * 0.92 + 18 * u + 4);
  // hearts
  const hs = 28 * u + 4;
  for (let i = 0; i < LIVES; i++) {
    const pop = heartPop[i];
    ctx.save(); ctx.translate(16 + hs * 0.6 + i * hs * 1.15, top + 16 + hs * 0.55);
    const sc = 1 + pop * 0.6; ctx.scale(sc, sc); ctx.globalAlpha = i < lives ? 1 : 1 - pop * 0.5;
    heart(0, 0, hs, i < lives); ctx.restore();
  }
  // wind
  if (wind.phase !== 'idle' && windOn) {
    const dir = wind.dir;
    if (wind.phase === 'warn' && Math.floor(wind.t * 6) % 2 === 0) {
      const x = dir > 0 ? 34 * u + 10 : W - 34 * u - 10, y = H * 0.42;
      ctx.save(); ctx.translate(x, y); ctx.scale(dir, 1);
      ctx.beginPath(); ctx.moveTo(-22 * u, -12 * u); ctx.lineTo(4 * u, -12 * u); ctx.lineTo(4 * u, -26 * u); ctx.lineTo(30 * u, 0); ctx.lineTo(4 * u, 26 * u); ctx.lineTo(4 * u, 12 * u); ctx.lineTo(-22 * u, 12 * u); ctx.closePath();
      ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = INK; ctx.stroke(); ctx.restore();
      outlined('Wind!', W / 2, H * 0.42 + 10 * u, Math.round(30 * u + 6), '#fff');
    }
    if (wind.phase === 'blow') {
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      for (let i = 0; i < 9; i++) {
        const yy = H * (0.15 + i * 0.08), sp = (t * 900 + i * 377) % (W + 200) - 100;
        const x0 = dir > 0 ? sp : W - sp;
        ctx.beginPath(); ctx.moveTo(x0, yy); ctx.lineTo(x0 - dir * (40 + (i % 3) * 25), yy); ctx.stroke();
      }
    }
  }
  // banners
  if (banners.length) {
    const b = banners[0], k = b.t;
    const pop = k < 0.2 ? k / 0.2 : k > 1.55 ? Math.max(0, 1 - (k - 1.55) / 0.25) : 1;
    const sc = k < 0.2 ? 0.6 + 0.4 * pop + Math.sin(pop * Math.PI) * 0.15 : pop;
    ctx.save(); ctx.translate(W / 2, H * 0.34); ctx.scale(sc, sc); ctx.globalAlpha = Math.min(1, pop * 1.5);
    const fs = Math.round(30 * u + 6);
    ctx.font = '700 ' + fs + 'px Fredoka, sans-serif';
    const tw = Math.max(ctx.measureText(b.text).width, 120 * u) + 48 * u + (b.icon ? 60 * u : 0), th = fs * (b.sub ? 2.3 : 1.6);
    rr(ctx, -tw / 2, -th / 2, tw, th, 18 * u); ctx.fillStyle = CREAM; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = INK; ctx.stroke();
    const ox = b.icon ? 28 * u : 0;
    if (b.icon) {
      const d = ITEMS[b.icon], s2 = Math.min(44 * u / (d.hw * 2), 36 * u / (d.hh * 2));
      ctx.save(); ctx.translate(-tw / 2 + 40 * u, 0); ctx.scale(s2, s2); ctx.lineWidth = 0.07; ctx.strokeStyle = INK; ctx.lineJoin = 'round';
      d.draw(ctx, { color: d.colors[0], id: 3, landed: true, wig: 0 }, t); ctx.restore();
    }
    ctx.fillStyle = INK; ctx.textBaseline = 'middle';
    ctx.fillText(b.text, ox, b.sub ? -fs * 0.32 : 2);
    if (b.sub) { ctx.font = '600 ' + Math.round(fs * 0.5) + 'px Fredoka, sans-serif'; ctx.fillStyle = PINK; ctx.fillText(b.sub, ox, fs * 0.5); }
    ctx.restore();
    ctx.textBaseline = 'alphabetic';
  }
  // countdown / face messages
  if (state === 'count') {
    if (faceHold) msgBand(face.seen < 0 ? 'Show your face to the camera' : "Can't see you. Face the camera", u);
    else { const c = Math.max(1, Math.ceil(countT)); const k = countT % 1; outlined(String(c), W / 2, H * 0.5, Math.round((90 + 40 * k) * u), SUN); msgBand('Leave room above your head', u, H * 0.62); }
  } else if (state === 'play' && faceHold) msgBand("Can't see you. Face the camera", u);
}

function msgBand(text, u, y) {
  y = y || H * 0.5;
  const fs = Math.round(17 * u + 4);
  ctx.font = '600 ' + fs + 'px Fredoka, sans-serif';
  const tw = ctx.measureText(text).width + 32;
  rr(ctx, W / 2 - tw / 2, y - fs, tw, fs * 2, fs); ctx.fillStyle = 'rgba(42,20,51,.85)'; ctx.fill();
  ctx.fillStyle = CREAM; ctx.textBaseline = 'middle'; ctx.fillText(text, W / 2, y + 1); ctx.textBaseline = 'alphabetic';
}

function render(now) {
  const t = now / 1000;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const cam = camLive();
  if (cam) drawCamera();
  else {
    if (!backdrop || backdrop.width !== cvs.width || backdrop.height !== cvs.height || backdropTheme !== themeNow().id) buildBackdrop();
    ctx.drawImage(backdrop, 0, 0, W, H);
  }
  const shx = shake > 0 ? rnd(-1, 1) * shake * 10 : 0, shy = shake > 0 ? rnd(-1, 1) * shake * 10 : 0;
  if (!head) return;
  worldTransform(shx, shy);
  if (mode === 'camera') drawTrayOnly(); else drawCharacter(t);
  if (!cam && mode !== 'camera') { ctx.setTransform(DPR, 0, 0, DPR, 0, 0); drawFloor(); worldTransform(shx, shy); }
  if (hover && (state === 'play')) drawHover(t);
  for (const it of items) { const p = it.body.getPosition(); drawItem(it, p.x, p.y, it.body.getAngle(), t); }
  drawParts();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const tx of texts) {
    const [sx, sy] = toScreen(tx.x, tx.y);
    const k = tx.t / 1.1, sc = tx.t < 0.12 ? 0.5 + tx.t / 0.12 * 0.5 : 1;
    ctx.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
    const fs = Math.round(tx.size * sc * Math.min(1.3, W / 380));
    ctx.font = '700 ' + fs + 'px Fredoka, sans-serif';
    const half = ctx.measureText(tx.s).width / 2 + 8;
    outlined(tx.s, clamp(sx + shx, half, W - half), sy + shy, fs, tx.col);
  }
  ctx.globalAlpha = 1;
  ctx.textBaseline = 'alphabetic';
  drawHUD(t);
}

// ---------------------------------------------------------------- main loop
let last = performance.now(), acc = 0;
let raf = 0, active = false;
function frame(now) {
  if (!active) { raf = 0; return; }
  raf = requestAnimationFrame(frame);
  tick(now);
}
function startLoop() {
  active = true;
  if (!raf) { last = performance.now(); acc = 0; raf = requestAnimationFrame(frame); }
}
function stopLoop() { active = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
function tick(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  try {
    const frozen = state === 'paused' || state === 'loading' || faceHold;
    if (world && !frozen) {
      acc += dt * timeScale;
      let n = 0;
      while (acc >= DT && n < 5) { stepWorld(DT); acc -= DT; n++; }
      if (n === 5) acc = 0;
    }
    update(frozen && state !== 'loading' && !faceHold ? 0 : dt, now);
    render(now);
  } catch (e) {
    console.warn('Head Balance frame error', e);
  }
}

// ---------------------------------------------------------------- UI
function showOverlay(id) {
  const map = { loading: 'bLoading', paused: 'bPaused', over: 'bOver' };
  for (const k in map) $(map[k]).hidden = k !== id;
}
let toastT = 0;
function toast(msg, ms) {
  if (APP()) { APP().toast(msg, ms); return; }
  const el = $('toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), ms || 3200);
}

function resultText() {
  const row = scoredTypes.slice(-14).map(t => ITEMS[t].emoji).join('');
  return 'Tippy Tower · Balance: I balanced ' + score + ' thing' + (score === 1 ? '' : 's') + ' on my head' + (row ? ' ' + row : '') +
    '\nTallest stack: ' + stackMax + ' · My best: ' + best + '\nCan you beat it?';
}

function setupUI() {
  $('bLoadcancel').addEventListener('click', () => { camToken++; if (tracker) tracker.stop(); startRun('touch'); });
  $('bFacecancel').addEventListener('click', () => { if (tracker) tracker.stop(); recClear(); startRun('touch'); });
  $('bAgain').addEventListener('click', () => {
    sfx.init();
    if (mode === 'camera' && tracker && tracker.live) startRun('camera'); else startRun(mode === 'tilt' ? 'tilt' : 'touch');
  });
  $('bOmenu').addEventListener('click', goMenu);
  $('bPmenu').addEventListener('click', goMenu);
  $('bRestart').addEventListener('click', () => {
    if (mode === 'camera' && tracker && tracker.live) startRun('camera'); else startRun(mode === 'tilt' ? 'tilt' : 'touch');
  });
  $('bResume').addEventListener('click', resume);
  $('bPausebtn').addEventListener('click', () => state === 'paused' ? resume() : pause());
  $('bMutebtn').addEventListener('click', () => { sfx.init(); if (APP()) APP().toggleMute(); });
  const rb = $('bRecbtn');
  rb.addEventListener('click', () => {
    rec.on = !rec.on; rb.setAttribute('aria-pressed', String(rec.on));
    if (rec.on) { toast('Recording on: each camera run is saved as a clip you can download.'); if (state === 'count' || state === 'play') recStart(); }
    else { recClear(); }
  });
  $('bCopy').addEventListener('click', () => {
    const txt = resultText();
    const fallback = () => { const ta = $('bCopytext'); ta.value = txt; ta.hidden = false; ta.focus(); ta.select(); toast('Copying is blocked here: the text is selected, copy it yourself.'); };
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) { fallback(); return; }
      navigator.clipboard.writeText(txt).then(() => toast('Result copied. Paste it anywhere.'), fallback);
    } catch (e) { fallback(); }
  });
  // pointer input: touch/pen drag is relative; a mouse steers directly
  let drag = null;
  cvs.addEventListener('pointerdown', e => {
    if (state !== 'play' || mode !== 'touch') return;
    sfx.init();
    if (e.pointerType === 'mouse') return;
    drag = { id: e.pointerId, x: e.clientX };
    try { cvs.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    e.preventDefault();
  });
  cvs.addEventListener('pointermove', e => {
    if (state !== 'play' || mode !== 'touch') return;
    if (drag && e.pointerId === drag.id) {
      const dx = e.clientX - drag.x; drag.x = e.clientX;
      ctl.tx += dx * 1.15 / (S * zoom);
    } else if (!drag && e.pointerType === 'mouse') {
      const r = cvs.getBoundingClientRect();
      ctl.tx = worldFromScreen(e.clientX - r.left, 0)[0];
    }
  });
  const end = e => { if (drag && e.pointerId === drag.id) drag = null; };
  cvs.addEventListener('pointerup', end);
  cvs.addEventListener('pointercancel', end);
  const KEYS = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', KeyQ: 'tiltL', KeyE: 'tiltR' };
  addEventListener('keydown', e => {
    if (!active) return;
    if (KEYS[e.code]) { ctl.keys[KEYS[e.code]] = true; if (state === 'play') e.preventDefault(); }
    if (e.code === 'KeyP' || e.code === 'Escape') { state === 'paused' ? resume() : pause(); }
  });
  addEventListener('keyup', e => { if (KEYS[e.code]) ctl.keys[KEYS[e.code]] = false; });
  addEventListener('blur', () => { ctl.keys = {}; });
  document.addEventListener('visibilitychange', () => { if (document.hidden && active) pause(); });
}

// ---------------------------------------------------------------- hooks for the Tippy Tower shell
let booted = false;
function boot() {
  if (booted || !pl) return;
  booted = true;
  const ro = new ResizeObserver(resize);
  ro.observe(stage);
  resize();
  makeWorld();
  setupUI();
  buildAttract();
}
// m: 'touch' | 'tilt' | 'camera'
HB.start = function (m) {
  boot();
  best = (APP() && APP().save.bbest) || 0;
  stage.hidden = false;
  resize();
  backdrop = null;
  startLoop();
  sfx.init();
  if (m === 'camera') startCamera(); else startRun(m);
};
HB.syncMute = function (m) { sfx.setMuted(m); const mb = $('bMutebtn'); mb.classList.toggle('off', m); mb.setAttribute('aria-label', m ? 'Sound off' : 'Sound on'); };
HB.refreshTheme = function () { backdrop = null; };
// Step the game by hand (automated tests: a hidden browser tab barely runs rAF).
HB.tick = function (n, each) { for (let i = 0; i < n; i++) { if (each) each(); tick(last + 1000 / 60); } };
// Read-only peek at the run, handy for testing from the console.
HB.peek = () => ({ W, H, DPR, FL, state, mode, headX: head ? +head.getPosition().x.toFixed(2) : 0, hoverX: hover ? +hover.x.toFixed(2) : null, fallX: (items.find(i => !i.landed && !i.dead) || {body:null}).body ? +items.find(i => !i.landed && !i.dead).body.getPosition().x.toFixed(2) : null, S: +S.toFixed(1), score, lives, items: items.length, hover: hover && hover.type, stackTop: +stackTop.toFixed(2), stackMax, zoom: +zoom.toFixed(2), danger: +danger.toFixed(2), unlocked: [...unlocked], best, faceHold });
}
