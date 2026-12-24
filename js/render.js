/* Tippy Tower - drawing helpers. World drawing uses metres with y pointing up. */
(function () {
  'use strict';
  const TT = window.TT;
  const clamp = TT.clamp;
  const R = (TT.render = {});
  const TAU = Math.PI * 2;

  // ---------- colour ----------
  const rgbCache = {};
  function rgb(h) {
    let c = rgbCache[h];
    if (!c) {
      const s = h.replace('#', '');
      c = rgbCache[h] = [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
    }
    return c;
  }
  function mix(a, b, t) {
    const A = rgb(a), B = rgb(b);
    let out = '#';
    for (let i = 0; i < 3; i++) out += Math.round(A[i] + (B[i] - A[i]) * t).toString(16).padStart(2, '0');
    return out;
  }
  const shadeCache = {};
  function shade(c, t) {
    const k = c + t;
    let v = shadeCache[k];
    if (!v) v = shadeCache[k] = t < 0 ? mix(c, '#000000', -t) : mix(c, '#ffffff', t);
    return v;
  }
  R.mix = mix;
  R.shade = shade;

  // ---------- shape paths ----------
  function roundedPath(pts, r) {
    const p = new Path2D();
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n];
      const e1 = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const e2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
      const rr = Math.min(r, e1 * 0.42, e2 * 0.42);
      if (i === 0) p.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      p.arcTo(b[0], b[1], (b[0] + c[0]) / 2, (b[1] + c[1]) / 2, rr);
    }
    p.closePath();
    return p;
  }
  R.prepShapes = function () {
    for (const s of TT.SHAPES) {
      s.path = roundedPath(s.outline, 0.13);
      s.pathM = roundedPath(s.outline.map(([x, y]) => [-x, y]).reverse(), 0.13);
    }
  };

  // ---------- faces ----------
  // mode: idle | blink | happy | scared | fall | dead. (lx, ly): unit look direction in the face frame.
  function drawFace(ctx, fx, fy, s, mode, lx, ly, theme) {
    const ink = theme.ink;
    const neon = theme.style === 'neon';
    ctx.save();
    ctx.translate(fx, fy);
    const ex = 0.25 * s, ey = 0.07 * s, er = 0.15 * s;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineWidth = 0.07 * s;
    if (mode === 'dead') {
      const d = er * 0.75;
      ctx.beginPath();
      for (const sx of [-ex, ex]) {
        ctx.moveTo(sx - d, ey - d); ctx.lineTo(sx + d, ey + d);
        ctx.moveTo(sx - d, ey + d); ctx.lineTo(sx + d, ey - d);
      }
      ctx.stroke();
    } else if (mode === 'happy') {
      ctx.beginPath();
      for (const sx of [-ex, ex]) {
        ctx.moveTo(sx - er * 0.85, ey - er * 0.2);
        ctx.quadraticCurveTo(sx, ey + er * 1.1, sx + er * 0.85, ey - er * 0.2);
      }
      ctx.stroke();
    } else if (mode === 'blink') {
      ctx.beginPath();
      for (const sx of [-ex, ex]) { ctx.moveTo(sx - er * 0.8, ey); ctx.lineTo(sx + er * 0.8, ey); }
      ctx.stroke();
    } else {
      const big = mode === 'scared' || mode === 'fall';
      const r = er * (big ? 1.2 : 1);
      ctx.fillStyle = neon ? 'rgba(255,255,255,0.16)' : '#ffffff';
      ctx.beginPath();
      for (const sx of [-ex, ex]) { ctx.moveTo(sx + r, ey); ctx.arc(sx, ey, r, 0, TAU); }
      ctx.fill();
      const pr = r * (mode === 'scared' ? 0.38 : 0.56);
      const off = (r - pr) * 0.85;
      ctx.fillStyle = ink;
      ctx.beginPath();
      for (const sx of [-ex, ex]) {
        const px = sx + lx * off, py = ey + ly * off;
        ctx.moveTo(px + pr, py);
        ctx.arc(px, py, pr, 0, TAU);
      }
      ctx.fill();
      if (!neon) {
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.beginPath();
        for (const sx of [-ex, ex]) {
          const px = sx + lx * off - pr * 0.35, py = ey + ly * off + pr * 0.38;
          ctx.moveTo(px + pr * 0.3, py);
          ctx.arc(px, py, pr * 0.3, 0, TAU);
        }
        ctx.fill();
      }
    }
    const my = -0.2 * s;
    ctx.fillStyle = ink;
    ctx.beginPath();
    if (mode === 'fall') {
      ctx.ellipse(0, my, 0.07 * s, 0.09 * s, 0, 0, TAU);
      ctx.fill();
    } else if (mode === 'scared') {
      ctx.moveTo(-0.14 * s, my);
      for (let i = 1; i <= 4; i++) ctx.lineTo(-0.14 * s + i * 0.07 * s, my + (i % 2 ? 0.04 * s : -0.04 * s));
      ctx.stroke();
    } else if (mode === 'happy') {
      ctx.moveTo(-0.14 * s, my + 0.03 * s);
      ctx.quadraticCurveTo(0, my - 0.22 * s, 0.14 * s, my + 0.03 * s);
      ctx.closePath();
      ctx.fill();
    } else if (mode === 'dead') {
      ctx.moveTo(-0.09 * s, my); ctx.lineTo(0.09 * s, my);
      ctx.stroke();
    } else {
      ctx.moveTo(-0.1 * s, my + 0.02 * s);
      ctx.quadraticCurveTo(0, my - 0.1 * s, 0.1 * s, my + 0.02 * s);
      ctx.stroke();
    }
    if (!neon && mode !== 'dead') {
      ctx.fillStyle = 'rgba(255,70,120,0.28)';
      ctx.beginPath();
      for (const sx of [-ex * 1.5, ex * 1.5]) { ctx.moveTo(sx + 0.075 * s, my + 0.03 * s); ctx.ellipse(sx, my + 0.03 * s, 0.075 * s, 0.05 * s, 0, 0, TAU); }
      ctx.fill();
    }
    ctx.restore();
  }

  // ---------- blocks ----------
  const gradCache = {};
  // o: { def, mirror, color, x, y, a, sq, face, lookX, lookY, seed }
  R.drawBlock = function (ctx, o, theme, t) {
    const def = o.def, bb = def.bbox, c = o.color;
    const path = o.mirror ? def.pathM : def.path;
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.rotate(o.a);
    const sq = clamp(o.sq * (theme.style === 'jelly' ? 1.6 : 1), -0.4, 0.4);
    if (sq) {
      ctx.translate(0, bb.minY);
      ctx.scale(1 - sq * 0.6, 1 + sq);
      ctx.translate(0, -bb.minY);
    }
    const st = theme.style;
    if (st === 'brick' && def.top) {
      let x0 = def.top[0], x1 = def.top[1];
      if (o.mirror) { const k = x0; x0 = -x1; x1 = -k; }
      const n = Math.max(1, Math.round((x1 - x0) / 0.42));
      const step = (x1 - x0) / n;
      ctx.fillStyle = shade(c, 0.12);
      ctx.strokeStyle = shade(c, -0.45);
      ctx.lineWidth = 0.04;
      for (let i = 0; i < n; i++) {
        const sx = x0 + step * (i + 0.5);
        ctx.beginPath();
        ctx.rect(sx - 0.11, bb.maxY - 0.04, 0.22, 0.14);
        ctx.fill();
        ctx.stroke();
      }
    }
    if (st === 'neon') {
      ctx.fillStyle = '#150a33';
      ctx.fill(path);
      ctx.strokeStyle = c;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 0.22;
      ctx.stroke(path);
      ctx.globalAlpha = 1;
      ctx.lineWidth = 0.065;
      ctx.stroke(path);
    } else {
      if (st === 'gold') {
        const k = def.id + c + (o.mirror ? 'm' : '');
        let g = gradCache[k];
        if (!g) {
          g = gradCache[k] = ctx.createLinearGradient(bb.minX, bb.maxY, bb.maxX, bb.minY);
          g.addColorStop(0, shade(c, 0.55));
          g.addColorStop(0.45, c);
          g.addColorStop(1, shade(c, -0.35));
        }
        ctx.fillStyle = g;
      } else {
        ctx.fillStyle = c;
      }
      if (st === 'jelly') ctx.globalAlpha = 0.82;
      ctx.fill(path);
      ctx.globalAlpha = 1;
      ctx.save();
      ctx.clip(path);
      if (st !== 'gold') {
        ctx.fillStyle = st === 'jelly' ? 'rgba(60,0,60,0.18)' : shade(c, -0.16);
        ctx.fillRect(bb.minX - 0.1, bb.minY - 0.1, bb.w + 0.2, 0.3);
      }
      if (st === 'candy' || st === 'brick') {
        ctx.fillStyle = 'rgba(255,255,255,0.3)';
        ctx.fillRect(bb.minX - 0.1, bb.maxY - 0.16, bb.w + 0.2, 0.3);
      }
      if (st === 'candy' || st === 'jelly') {
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.beginPath();
        ctx.ellipse(bb.minX + 0.24, bb.maxY - 0.24, st === 'jelly' ? 0.16 : 0.08, st === 'jelly' ? 0.07 : 0.06, 0.4, 0, TAU);
        ctx.fill();
      }
      if (st === 'gold') {
        const span = bb.w + 2.5;
        const bx = bb.minX - 1 + (((t * 0.7 + (o.seed || 0)) % 3) / 3) * span;
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.beginPath();
        ctx.moveTo(bx, bb.minY - 0.1);
        ctx.lineTo(bx + 0.22, bb.minY - 0.1);
        ctx.lineTo(bx + 0.62, bb.maxY + 0.1);
        ctx.lineTo(bx + 0.4, bb.maxY + 0.1);
        ctx.fill();
      }
      ctx.restore();
      ctx.lineWidth = 0.055;
      ctx.strokeStyle = st === 'jelly' ? shade(c, -0.3) : shade(c, st === 'gold' ? -0.5 : -0.42);
      ctx.stroke(path);
    }
    // Face. The look vector arrives in world space: rotate it into the block's frame.
    const f = def.faceAt;
    const fx = o.mirror ? -f.x : f.x;
    const ca = Math.cos(-o.a), sa = Math.sin(-o.a);
    const lx = (o.lookX || 0) * ca - (o.lookY || 0) * sa;
    const ly = (o.lookX || 0) * sa + (o.lookY || 0) * ca;
    drawFace(ctx, fx, f.y, f.s, o.face || 'idle', lx, ly, theme);
    ctx.restore();
  };

  // Glue blob between welded blocks: white, turning red as the joint is stressed.
  R.drawGlue = function (ctx, x, y, a, stress, t, theme) {
    const s = clamp(stress, 0, 1.2);
    let col = theme.style === 'neon' ? '#2bf2ff' : '#ffffff';
    if (s > 0.45) col = mix(col, '#ff2d55', clamp((s - 0.45) / 0.5, 0, 1));
    const pulse = s > 0.7 ? 1 + Math.sin(t * 30) * 0.15 : 1;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.92;
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.27, 0.075, 0, 0, TAU);
    ctx.moveTo(-0.08, -0.05);
    ctx.arc(-0.12, -0.07, 0.045, 0, TAU);
    ctx.moveTo(0.14, -0.06);
    ctx.arc(0.1, -0.09, 0.035, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.restore();
  };

  // ---------- sky, scenery (screen space) ----------
  const STARS = [];
  for (let i = 0; i < 90; i++) STARS.push({ x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.4, p: Math.random() * TAU });

  R.drawSky = function (ctx, w, h, theme, alt, t) {
    const k1 = clamp(alt / 95, 0, 1), k2 = clamp((alt - 95) / 80, 0, 1);
    let top = mix(theme.sky[0], '#1b1d63', k1), bot = mix(theme.sky[1], '#7b5ccc', k1);
    top = mix(top, '#03030b', k2);
    bot = mix(bot, '#11143a', k2);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, top);
    g.addColorStop(1, bot);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const sa = theme.night ? 0.85 : clamp((alt - 55) / 60, 0, 1);
    if (sa > 0.01) {
      ctx.fillStyle = '#ffffff';
      for (const s of STARS) {
        ctx.globalAlpha = sa * (0.55 + 0.45 * Math.sin(t * 2 + s.p));
        ctx.fillRect(s.x * w, s.y * h, s.r, s.r);
      }
      ctx.globalAlpha = 1;
    }
  };

  R.drawSun = function (ctx, x, y, r, theme) {
    ctx.fillStyle = theme.sun;
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.6, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  };

  // Rolling hills on the horizon. hy: horizon screen y, S: pixels per metre, seed shifts the shape.
  R.drawHills = function (ctx, w, h, hy, S, color, amp, seed) {
    if (hy > h + 10) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let px = 0; px <= w + 8; px += 8) {
      const wx = (px - w / 2) / S;
      const y = hy - (amp * (0.55 + 0.3 * Math.sin(wx * 0.55 + seed) + 0.18 * Math.sin(wx * 1.7 + seed * 2))) * S;
      ctx.lineTo(px, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
  };

  R.drawCloud = function (ctx, x, y, s, alpha, color) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x + s, y);
    ctx.arc(x, y, s, 0, TAU);
    ctx.moveTo(x + s * 1.6, y + s * 0.25);
    ctx.arc(x + s * 0.95, y + s * 0.25, s * 0.68, 0, TAU);
    ctx.moveTo(x - s * 0.3, y + s * 0.3);
    ctx.arc(x - s * 0.95, y + s * 0.3, s * 0.62, 0, TAU);
    ctx.moveTo(x + s * 0.9, y - s * 0.3);
    ctx.arc(x + s * 0.35, y - s * 0.35, s * 0.6, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
  };

  // ---------- sea and plinth (world space) ----------
  R.SEA_Y = -1.2;
  R.drawSea = function (ctx, theme, left, right, bottom, t, front) {
    const y0 = R.SEA_Y;
    const g = ctx.createLinearGradient(0, y0, 0, y0 - 6);
    g.addColorStop(0, theme.sea[0]);
    g.addColorStop(1, theme.sea[1]);
    ctx.fillStyle = g;
    ctx.globalAlpha = front ? 0.72 : 1;
    ctx.beginPath();
    ctx.moveTo(left, bottom);
    const ph = front ? 1.7 : 0;
    for (let x = left; x <= right + 0.3; x += 0.3) {
      ctx.lineTo(x, y0 + (front ? -0.08 : 0.06) + Math.sin(x * 1.3 + t * 1.6 + ph) * 0.07);
    }
    ctx.lineTo(right, bottom);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    if (front) {
      ctx.strokeStyle = theme.foam;
      ctx.lineWidth = 0.07;
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      for (let x = left; x <= right + 0.3; x += 0.3) {
        const y = y0 - 0.08 + Math.sin(x * 1.3 + t * 1.6 + ph) * 0.07;
        if (x === left) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  };

  R.drawPlinth = function (ctx, theme, hw) {
    const g = ctx.createLinearGradient(-hw, 0, hw, 0);
    g.addColorStop(0, theme.plinth[0]);
    g.addColorStop(1, theme.plinth[1]);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.rect(-hw, -8, hw * 2, 8);
    ctx.fill();
    // vertical candy stripes
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    for (let x = -hw + 0.35; x < hw; x += 0.9) ctx.fillRect(x, -8, 0.32, 8);
    // frosting band with scallops
    ctx.fillStyle = theme.frost;
    ctx.beginPath();
    ctx.rect(-hw - 0.08, -0.34, hw * 2 + 0.16, 0.34);
    for (let x = -hw + 0.2; x <= hw; x += 0.44) {
      ctx.moveTo(x + 0.2, -0.34);
      ctx.arc(x, -0.34, 0.2, 0, TAU);
    }
    ctx.fill();
    ctx.strokeStyle = theme.style === 'neon' ? '#2bf2ff' : theme.ink;
    ctx.lineWidth = 0.06;
    ctx.beginPath();
    ctx.moveTo(-hw - 0.08, 0);
    ctx.lineTo(hw + 0.08, 0);
    ctx.stroke();
  };

  // ---------- the crane claw (world space) ----------
  R.drawClaw = function (ctx, x, gripY, lift, open, spread, railY, left, right, theme) {
    const dark = theme.night || theme.lightClaw ? '#bfe9ff' : '#3d3550';
    const gold = '#ffcf4d';
    const gy = gripY + lift * 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = dark;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.moveTo(left, railY);
    ctx.lineTo(right, railY);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 0.06;
    ctx.beginPath();
    ctx.moveTo(x, railY);
    ctx.lineTo(x, gy + 0.3);
    ctx.stroke();
    ctx.fillStyle = dark;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x - 0.45, railY - 0.2, 0.9, 0.4, 0.12); else ctx.rect(x - 0.45, railY - 0.2, 0.9, 0.4);
    ctx.fill();
    ctx.fillStyle = gold;
    ctx.beginPath();
    ctx.arc(x - 0.24, railY + 0.2, 0.09, 0, TAU);
    ctx.arc(x + 0.24, railY + 0.2, 0.09, 0, TAU);
    ctx.fill();
    ctx.lineWidth = 0.11;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(x, gy + 0.3);
      ctx.rotate(side * open * 0.65);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(side * spread, -0.1);
      ctx.lineTo(side * spread, -0.46);
      ctx.lineTo(side * (spread - 0.15), -0.55);
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = gold;
    ctx.strokeStyle = dark;
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    ctx.arc(x, gy + 0.3, 0.17, 0, TAU);
    ctx.fill();
    ctx.stroke();
  };

  // ---------- particles (world space) ----------
  R.drawParticles = function (ctx, list) {
    for (const p of list) {
      const a = clamp(p.life / p.max, 0, 1);
      ctx.globalAlpha = p.type === 'dust' ? a * 0.7 : Math.min(1, a * 1.6);
      ctx.fillStyle = p.color;
      if (p.type === 'star') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        const s = p.size;
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const r = i % 2 ? s * 0.45 : s;
          const an = (i * Math.PI) / 5;
          ctx.lineTo(Math.cos(an) * r, Math.sin(an) * r);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else if (p.type === 'conf' || p.type === 'chip') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-p.size, -p.size * 0.5, p.size * 2, p.size);
        ctx.restore();
      } else {
        const s = p.type === 'dust' ? p.size * (1.6 - a * 0.6) : p.size;
        ctx.beginPath();
        ctx.arc(p.x, p.y, s, 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  };

  // ---------- text (screen space) ----------
  R.drawPopup = function (ctx, text, x, y, scale, alpha, color, size) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.font = '700 ' + size + 'px Fredoka, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = alpha;
    ctx.lineWidth = size * 0.24;
    ctx.strokeStyle = '#2b1b2e';
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };

  // ---------- small previews (next piece, theme cards) ----------
  R.drawPreview = function (cv, piece, theme) {
    const c = cv.getContext('2d');
    const d = Math.min(2, window.devicePixelRatio || 1);
    const w = cv.clientWidth || 56, h = cv.clientHeight || 56;
    if (cv.width !== Math.round(w * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, cv.width, cv.height);
    if (!piece) return;
    const bb = piece.def.bbox;
    const s = Math.min((w * 0.8) / bb.w, (h * 0.8) / bb.h, w / 2.2) * d;
    c.setTransform(s, 0, 0, -s, (w * d) / 2, (h * d) / 2);
    c.translate(-(bb.minX + bb.maxX) / 2 * (piece.mirror ? -1 : 1), -(bb.minY + bb.maxY) / 2);
    R.drawBlock(c, { def: piece.def, mirror: piece.mirror, color: piece.color, x: 0, y: 0, a: 0, sq: 0, face: 'idle', lookX: 0, lookY: -1 }, theme, 0);
  };

  R.drawThemeCard = function (cv, theme, locked) {
    const c = cv.getContext('2d');
    const d = Math.min(2, window.devicePixelRatio || 1);
    const w = cv.clientWidth || 140, h = cv.clientHeight || 110;
    cv.width = Math.round(w * d);
    cv.height = Math.round(h * d);
    c.setTransform(d, 0, 0, d, 0, 0);
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, theme.sky[0]);
    g.addColorStop(1, theme.sky[1]);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    const S = h / 4.6;
    c.setTransform(S * d, 0, 0, -S * d, (w * d) / 2, (h - 0.55 * S) * d);
    R.drawSea(c, theme, -6, 6, -3, 0, false);
    R.drawPlinth(c, theme, 1.6);
    const sh = TT.SHAPE;
    const stack = [[sh.tub, 0, 0.5, 0], [sh.cube, 0.12, 1.6, 1], [sh.pip, -0.05, 2.65, 2]];
    for (const [def, x, y, ci] of stack) {
      R.drawBlock(c, { def, mirror: false, color: theme.colors[ci % theme.colors.length], x, y, a: 0, sq: 0, face: ci === 2 ? 'happy' : 'idle', lookX: 0.3, lookY: 0.6, seed: ci }, theme, 0.5);
    }
    if (locked) {
      c.setTransform(d, 0, 0, d, 0, 0);
      c.fillStyle = 'rgba(30,20,40,0.55)';
      c.fillRect(0, 0, w, h);
    }
  };
})();
