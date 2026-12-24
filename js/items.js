// Head Balance: item types and their code-drawn art.
// Every draw() works in the body's local frame: origin at the body centre,
// 1 unit = 1 world unit, y pointing DOWN (so "up" on screen is negative y).
window.HB = window.HB || {};
(() => {
  const INK = '#2A1433', CREAM = '#FFF6E0';

  function rr(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }
  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const f = v => Math.max(0, Math.min(255, Math.round(v + amt * 255)));
    return 'rgb(' + f(n >> 16) + ',' + f((n >> 8) & 255) + ',' + f(n & 255) + ')';
  }
  function thin(c, w, col) { c.lineWidth = w; c.strokeStyle = col; }

  const ITEMS = {
    book: {
      name: 'Book', trait: '', emoji: '📕', shape: 'box', hw: 0.55, hh: 0.15,
      density: 1, friction: 0.95, rest: 0.02, sound: 'paper',
      colors: ['#3D7BF7', '#E8425A', '#8E5CF7', '#19A58F'],
      draw(c, it) {
        rr(c, -0.55, -0.15, 1.1, 0.3, 0.07); c.fillStyle = it.color; c.fill(); c.stroke();
        c.fillStyle = CREAM; rr(c, -0.4, -0.085, 0.92, 0.17, 0.03); c.fill();
        c.save(); thin(c, 0.025, 'rgba(42,20,51,.3)');
        c.beginPath(); c.moveTo(-0.36, -0.03); c.lineTo(0.48, -0.03); c.moveTo(-0.36, 0.03); c.lineTo(0.48, 0.03); c.stroke();
        thin(c, 0.035, 'rgba(255,255,255,.65)');
        c.beginPath(); c.moveTo(-0.47, -0.1); c.lineTo(-0.47, 0.1); c.stroke();
        c.restore();
      }
    },
    pizza: {
      name: 'Pizza box', trait: '', emoji: '🍕', shape: 'box', hw: 0.66, hh: 0.09,
      density: 0.7, friction: 0.95, rest: 0.02, sound: 'paper',
      colors: ['#D99B52', '#E3AE6B'],
      draw(c, it) {
        rr(c, -0.66, -0.09, 1.32, 0.18, 0.03); c.fillStyle = it.color; c.fill(); c.stroke();
        c.save(); thin(c, 0.025, 'rgba(42,20,51,.45)');
        c.beginPath(); c.moveTo(-0.62, -0.025); c.lineTo(0.62, -0.025); c.stroke();
        c.fillStyle = '#E8425A';
        c.beginPath(); c.moveTo(0.05, 0.06); c.lineTo(0.27, 0.06); c.lineTo(0.16, -0.0); c.closePath(); c.fill();
        c.fillStyle = 'rgba(42,20,51,.18)';
        c.beginPath(); c.ellipse(-0.35, 0.03, 0.08, 0.03, 0, 0, 6.29); c.fill();
        c.restore();
      }
    },
    mug: {
      name: 'Mug', trait: '', emoji: '☕', shape: 'box', hw: 0.3, hh: 0.32,
      density: 1.1, friction: 0.9, rest: 0.03, sound: 'clink',
      colors: ['#FFFFFF', '#3D7BF7', '#FF3D6E', '#FFC83D'],
      draw(c, it, t) {
        c.save(); c.lineWidth = 0.15; c.strokeStyle = INK;
        c.beginPath(); c.arc(0.19, 0.0, 0.11, -1.4, 1.4); c.stroke();
        c.lineWidth = 0.05; c.strokeStyle = it.color; c.stroke(); c.restore();
        rr(c, -0.3, -0.32, 0.5, 0.64, 0.09); c.fillStyle = it.color; c.fill(); c.stroke();
        c.fillStyle = it.color === '#FFFFFF' ? '#FF3D6E' : CREAM;
        c.fillRect(-0.28, -0.06, 0.46, 0.1);
        c.fillStyle = 'rgba(255,255,255,.45)'; rr(c, -0.24, -0.26, 0.07, 0.4, 0.035); c.fill();
        if (!it.landed) {
          c.save(); thin(c, 0.04, 'rgba(255,255,255,.85)'); c.lineCap = 'round';
          for (let i = 0; i < 2; i++) {
            const x = -0.12 + i * 0.16, p = t * 4 + i * 2;
            c.beginPath(); c.moveTo(x, -0.4);
            c.bezierCurveTo(x + 0.08 * Math.sin(p), -0.5, x - 0.08 * Math.sin(p), -0.58, x, -0.68); c.stroke();
          }
          c.restore();
        }
      }
    },
    cake: {
      name: 'Cake', trait: '', emoji: '🍰', shape: 'box', hw: 0.6, hh: 0.27,
      density: 0.7, friction: 1.05, rest: 0.0, sound: 'squish',
      colors: ['#FF8FB1', '#B98CFF', '#FFFFFF'],
      draw(c, it) {
        rr(c, -0.6, 0.18, 1.2, 0.09, 0.04); c.fillStyle = '#fff'; c.fill(); c.stroke();
        rr(c, -0.54, -0.14, 1.08, 0.33, 0.05); c.fillStyle = '#F5C277'; c.fill(); c.stroke();
        c.fillStyle = CREAM; c.fillRect(-0.53, 0.02, 1.06, 0.05);
        c.beginPath(); c.moveTo(-0.57, -0.27); c.lineTo(0.57, -0.27); c.lineTo(0.57, -0.08);
        const drips = [0.42, 0.18, -0.06, -0.3, -0.5];
        let x = 0.57;
        for (const d of drips) { c.lineTo(d + 0.08, -0.08); c.quadraticCurveTo(d, 0.06, d - 0.08, -0.08); x = d - 0.08; }
        c.lineTo(-0.57, -0.08); c.closePath();
        c.fillStyle = it.color; c.fill(); c.stroke();
        const sp = ['#3D7BF7', '#FFC83D', '#19A58F', '#E8425A'];
        for (let i = 0; i < 7; i++) {
          c.fillStyle = sp[i % 4];
          c.save(); c.translate(-0.45 + i * 0.15, -0.19 + (i % 2) * 0.05); c.rotate(i); c.fillRect(-0.03, -0.012, 0.06, 0.024); c.restore();
        }
      }
    },
    fish: {
      name: 'Fish', trait: 'slippery', emoji: '🐟', shape: 'poly',
      verts: [[-0.64, 0], [-0.4, 0.21], [0.3, 0.22], [0.6, 0.03], [0.3, -0.2], [-0.4, -0.21]],
      density: 0.9, friction: 0.16, rest: 0.05, sound: 'slap',
      colors: ['#3FA9F5', '#FF8A3D', '#9B7BFF'],
      draw(c, it) {
        const col = it.color;
        c.beginPath(); c.moveTo(-0.38, 0); c.lineTo(-0.64, -0.22); c.quadraticCurveTo(-0.56, 0, -0.64, 0.22); c.closePath();
        c.fillStyle = shade(col, -0.12); c.fill(); c.stroke();
        c.beginPath(); c.moveTo(-0.08, -0.17); c.quadraticCurveTo(0.05, -0.32, 0.22, -0.19); c.closePath();
        c.fillStyle = shade(col, -0.12); c.fill(); c.stroke();
        c.beginPath(); c.ellipse(0.08, 0, 0.52, 0.21, 0, 0, 6.29); c.fillStyle = col; c.fill(); c.stroke();
        c.fillStyle = shade(col, 0.22); c.beginPath(); c.ellipse(0.12, 0.08, 0.34, 0.075, 0, 0, 6.29); c.fill();
        c.save(); thin(c, 0.03, INK); c.beginPath(); c.arc(0.2, 0, 0.14, -1.0, 1.0); c.stroke();
        thin(c, 0.02, 'rgba(42,20,51,.35)');
        for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(-0.2 + i * 0.13, -0.02, 0.07, -1.2, 1.2); c.stroke(); }
        c.restore();
        c.fillStyle = '#fff'; c.beginPath(); c.arc(0.4, -0.05, 0.07, 0, 6.29); c.fill(); c.lineWidth = 0.03; c.stroke();
        c.fillStyle = INK; c.beginPath(); c.arc(0.42, -0.05, 0.035, 0, 6.29); c.fill();
        c.fillStyle = 'rgba(255,255,255,.75)'; c.beginPath(); c.ellipse(-0.02, -0.11, 0.16, 0.03, -0.1, 0, 6.29); c.fill();
      }
    },
    jelly: {
      name: 'Jelly', trait: 'bouncy', emoji: '🍮', shape: 'box', hw: 0.38, hh: 0.26,
      density: 0.8, friction: 0.7, rest: 0.72, sound: 'boing',
      colors: ['#FF5D8F', '#33C9B6', '#FFB020'],
      draw(c, it) {
        rr(c, -0.42, 0.18, 0.84, 0.08, 0.04); c.fillStyle = '#fff'; c.fill(); c.stroke();
        c.beginPath();
        c.moveTo(-0.3, -0.26); c.lineTo(0.3, -0.26); c.quadraticCurveTo(0.38, -0.26, 0.38, -0.16);
        c.lineTo(0.38, 0.18); c.lineTo(-0.38, 0.18); c.lineTo(-0.38, -0.16); c.quadraticCurveTo(-0.38, -0.26, -0.3, -0.26); c.closePath();
        c.fillStyle = it.color; c.fill(); c.stroke();
        c.save(); thin(c, 0.03, 'rgba(255,255,255,.4)');
        for (const x of [-0.19, 0, 0.19]) { c.beginPath(); c.moveTo(x, -0.2); c.lineTo(x, 0.14); c.stroke(); }
        c.restore();
        c.fillStyle = 'rgba(255,255,255,.7)'; c.beginPath(); c.ellipse(-0.22, -0.15, 0.06, 0.035, -0.4, 0, 6.29); c.fill();
        c.fillStyle = INK;
        c.beginPath(); c.arc(-0.1, -0.03, 0.035, 0, 6.29); c.arc(0.1, -0.03, 0.035, 0, 6.29); c.fill();
        c.save(); c.lineWidth = 0.03; c.beginPath(); c.arc(0, 0.02, 0.06, 0.3, 2.84); c.stroke(); c.restore();
      }
    },
    cat: {
      name: 'Cat', trait: 'wiggly', emoji: '🐱', shape: 'box', hw: 0.5, hh: 0.27,
      density: 0.8, friction: 1.0, rest: 0.03, sound: 'meow',
      colors: ['#FF9A3C', '#9AA0B5', '#4A4458'],
      draw(c, it, t) {
        const col = it.color, dark = shade(col, -0.18);
        const flick = Math.sin(t * 3 + it.id) * 0.06 + (it.wig > 0 ? Math.sin(t * 30) * 0.15 * it.wig : 0);
        c.save(); c.lineCap = 'round';
        c.lineWidth = 0.17; c.strokeStyle = INK;
        c.beginPath(); c.moveTo(-0.42, 0.12); c.quadraticCurveTo(-0.66, 0.0, -0.58 + flick, -0.28); c.stroke();
        c.lineWidth = 0.09; c.strokeStyle = col; c.stroke(); c.restore();
        c.fillStyle = col;
        for (const [a, b, d] of [[0.14, 0.24, 0.32], [0.32, 0.42, 0.5]]) {
          c.beginPath(); c.moveTo(a, -0.17); c.lineTo(b, -0.37); c.lineTo(d, -0.15); c.closePath(); c.fill(); c.stroke();
        }
        rr(c, -0.5, -0.22, 1.0, 0.49, 0.2); c.fill(); c.stroke();
        c.save(); thin(c, 0.05, dark); c.lineCap = 'round';
        for (const x of [-0.3, -0.15, 0.0]) { c.beginPath(); c.moveTo(x, -0.21); c.lineTo(x + 0.05, -0.08); c.stroke(); }
        c.restore();
        c.fillStyle = shade(col, 0.12);
        c.beginPath(); c.ellipse(0.2, 0.24, 0.08, 0.045, 0, 0, 6.29); c.ellipse(0.38, 0.24, 0.08, 0.045, 0, 0, 6.29); c.fill();
        c.save(); c.lineWidth = 0.03; c.strokeStyle = INK; c.lineCap = 'round';
        const blink = (Math.sin(t * 1.3 + it.id * 3) > 0.96) || it.wig > 0.3;
        for (const ex of [0.25, 0.41]) {
          if (blink) { c.beginPath(); c.arc(ex, -0.05, 0.035, 3.4, 6.0); c.stroke(); }
          else { c.fillStyle = INK; c.beginPath(); c.ellipse(ex, -0.05, 0.028, 0.042, 0, 0, 6.29); c.fill(); }
        }
        c.fillStyle = '#FF7FA3'; c.beginPath(); c.moveTo(0.3, 0.02); c.lineTo(0.36, 0.02); c.lineTo(0.33, 0.055); c.closePath(); c.fill();
        c.beginPath(); c.moveTo(0.29, 0.08); c.quadraticCurveTo(0.31, 0.11, 0.33, 0.07); c.quadraticCurveTo(0.35, 0.11, 0.37, 0.08); c.stroke();
        thin(c, 0.015, 'rgba(42,20,51,.7)');
        c.beginPath(); c.moveTo(0.45, 0.04); c.lineTo(0.58, 0.01); c.moveTo(0.45, 0.07); c.lineTo(0.58, 0.08);
        c.moveTo(0.2, 0.04); c.lineTo(0.08, 0.01); c.moveTo(0.2, 0.07); c.lineTo(0.08, 0.08); c.stroke();
        c.restore();
      }
    },
    anvil: {
      name: 'Anvil', trait: 'heavy', emoji: '🔨', shape: 'poly',
      verts: [[-0.36, -0.27], [0.36, -0.27], [0.56, 0.27], [-0.56, 0.27]],
      density: 4, friction: 0.85, rest: 0.0, sound: 'clang',
      colors: ['#5C5C72'],
      draw(c, it) {
        c.beginPath();
        c.moveTo(-0.42, -0.27); c.lineTo(0.54, -0.27); c.lineTo(0.54, -0.13); c.lineTo(0.2, -0.11);
        c.quadraticCurveTo(0.12, 0.02, 0.14, 0.09); c.lineTo(0.36, 0.15); c.lineTo(0.36, 0.27); c.lineTo(-0.36, 0.27);
        c.lineTo(-0.36, 0.15); c.lineTo(-0.14, 0.09); c.quadraticCurveTo(-0.12, 0.02, -0.2, -0.11); c.lineTo(-0.42, -0.13);
        c.quadraticCurveTo(-0.52, -0.15, -0.64, -0.24); c.quadraticCurveTo(-0.52, -0.27, -0.42, -0.27); c.closePath();
        c.fillStyle = it.color; c.fill(); c.stroke();
        c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(-0.38, -0.235, 0.88, 0.05);
        c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(-0.33, 0.19, 0.66, 0.05);
        c.save(); c.translate(0, -0.03); c.scale(0.01, 0.01);
        c.fillStyle = '#fff'; c.font = '700 15px Fredoka, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText('100', 0, 0); c.restore();
      }
    },
    melon: {
      name: 'Melon', trait: 'rolls', emoji: '🍉', shape: 'circle', r: 0.4,
      density: 0.9, friction: 0.9, rest: 0.08, angDamp: 1.6, sound: 'thunk',
      colors: ['#2E9E48'],
      draw(c, it) {
        c.beginPath(); c.arc(0, 0, 0.4, 0, 6.29); c.fillStyle = it.color; c.fill();
        c.save(); c.clip();
        c.lineWidth = 0.08; c.strokeStyle = '#1D6E31';
        for (let i = -2; i <= 2; i++) {
          const x = i * 0.16;
          c.beginPath(); c.moveTo(x, -0.42);
          c.bezierCurveTo(x + 0.07, -0.2, x - 0.07, 0.0, x + 0.05, 0.2); c.lineTo(x, 0.42); c.stroke();
        }
        c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.ellipse(-0.15, -0.18, 0.1, 0.05, -0.6, 0, 6.29); c.fill();
        c.restore();
        c.beginPath(); c.arc(0, 0, 0.4, 0, 6.29); c.stroke();
        c.save(); c.lineWidth = 0.05; c.strokeStyle = '#7A4A23'; c.lineCap = 'round';
        c.beginPath(); c.moveTo(0, -0.4); c.quadraticCurveTo(0.03, -0.48, 0.09, -0.5); c.stroke(); c.restore();
      }
    }
  };

  for (const k in ITEMS) {
    const d = ITEMS[k];
    d.type = k;
    if (d.shape === 'poly') {
      d.hw = Math.max(...d.verts.map(v => Math.abs(v[0])));
      d.hh = Math.max(...d.verts.map(v => Math.abs(v[1])));
    } else if (d.shape === 'circle') { d.hw = d.hh = d.r; }
  }

  // Draw an item into a small canvas (side-panel chips, previews).
  function drawIcon(canvas, type, color) {
    const d = ITEMS[type], dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = canvas.clientWidth || 56, h = canvas.clientHeight || 40;
    canvas.width = w * dpr; canvas.height = h * dpr;
    const c = canvas.getContext('2d');
    const s = Math.min((w - 6) / (d.hw * 2 + 0.3), (h - 6) / (d.hh * 2 + 0.3));
    c.setTransform(dpr * s, 0, 0, dpr * s, dpr * w / 2, dpr * h / 2);
    c.lineWidth = 0.06; c.strokeStyle = INK; c.lineJoin = 'round';
    d.draw(c, { color: color || d.colors[0], id: 1, landed: true, wig: 0 }, 0);
  }

  HB.ITEMS = ITEMS;
  HB.drawIcon = drawIcon;
  HB.rr = rr;
  HB.shade = shade;
})();
