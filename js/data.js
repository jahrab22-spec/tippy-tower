/* Tippy Tower - shared data: seeded RNG, piece shapes, themes. */
(function () {
  'use strict';
  const TT = (window.TT = window.TT || {});

  // ---------- seeded random ----------
  TT.mulberry32 = function (a) {
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  TT.hashStr = function (s) {
    let h = 1779033703 ^ s.length;
    for (let i = 0; i < s.length; i++) {
      h = Math.imul(h ^ s.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^ (h >>> 16)) >>> 0;
  };

  // ---------- small math helpers ----------
  TT.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  TT.lerp = (a, b, t) => a + (b - a) * t;
  TT.easeOutBack = (t) => {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };

  // ---------- shapes (metres, y up, roughly centred on the bounding box) ----------
  function box(w, h) {
    const x = w / 2, y = h / 2;
    return [[-x, -y], [x, -y], [x, y], [-x, y]];
  }
  function ngon(n, r, rot) {
    const p = [];
    for (let i = 0; i < n; i++) {
      const a = rot + (i * 2 * Math.PI) / n;
      p.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    return p;
  }

  // parts: convex polygons for physics. outline: drawn shape (defaults to parts[0]).
  // tier: first piece number this shape can appear at. w: weight in the random pool.
  TT.SHAPES = [
    { id: 'cube', name: 'Bloop', parts: [box(1.2, 1.2)], tier: 0, w: 10 },
    { id: 'pip', name: 'Pip', parts: [box(0.9, 0.9)], tier: 0, w: 6 },
    { id: 'slab', name: 'Slab', parts: [box(2.2, 0.6)], tier: 0, w: 8 },
    { id: 'tub', name: 'Tubby', parts: [box(1.6, 1.0)], tier: 0, w: 7 },
    { id: 'hill', name: 'Hump', parts: [[[-0.9, -0.5], [0.9, -0.5], [0.5, 0.5], [-0.5, 0.5]]], tier: 3, w: 6, face: [0, -0.08, 0.55] },
    { id: 'pillar', name: 'Stretch', parts: [box(0.7, 1.7)], tier: 4, w: 6, face: [0, 0.3, 0.5] },
    {
      id: 'ell', name: 'Elbow', tier: 7, w: 5, mirror: true,
      parts: [
        [[-0.7, -0.75], [0.7, -0.75], [0.7, -0.15], [-0.7, -0.15]],
        [[-0.7, -0.15], [-0.1, -0.15], [-0.1, 0.75], [-0.7, 0.75]],
      ],
      outline: [[-0.7, -0.75], [0.7, -0.75], [0.7, -0.15], [-0.1, -0.15], [-0.1, 0.75], [-0.7, 0.75]],
      face: [0.05, -0.45, 0.5],
    },
    { id: 'cup', name: 'Cuppa', parts: [[[-0.45, -0.5], [0.45, -0.5], [0.85, 0.5], [-0.85, 0.5]]], tier: 8, w: 5, face: [0, 0.06, 0.55] },
    {
      id: 'tee', name: 'Tee', tier: 11, w: 4,
      parts: [
        [[-1, 0.2], [1, 0.2], [1, 0.7], [-1, 0.7]],
        [[-0.3, -0.7], [0.3, -0.7], [0.3, 0.2], [-0.3, 0.2]],
      ],
      outline: [[-0.3, -0.7], [0.3, -0.7], [0.3, 0.2], [1, 0.2], [1, 0.7], [-1, 0.7], [-1, 0.2], [-0.3, 0.2]],
      face: [0, 0.45, 0.42],
    },
    {
      id: 'arch', name: 'Archie', tier: 13, w: 4,
      parts: [
        [[-1, 0.1], [1, 0.1], [1, 0.6], [-1, 0.6]],
        [[-1, -0.6], [-0.5, -0.6], [-0.5, 0.1], [-1, 0.1]],
        [[0.5, -0.6], [1, -0.6], [1, 0.1], [0.5, 0.1]],
      ],
      outline: [[-1, -0.6], [-0.5, -0.6], [-0.5, 0.1], [0.5, 0.1], [0.5, -0.6], [1, -0.6], [1, 0.6], [-1, 0.6]],
      face: [0, 0.35, 0.42],
    },
    { id: 'nugget', name: 'Nugget', parts: [ngon(8, 0.64, Math.PI / 8)], tier: 16, w: 3 },
    // Reward piece: handed out after a perfect streak, never random.
    { id: 'beam', name: 'Mega Plank', parts: [box(3.0, 0.45)], tier: 999, w: 0, reward: true },
  ];
  TT.SHAPE = {};

  // Derived geometry: outline, bounding box, area, face anchor, top edge (for brick studs).
  for (const s of TT.SHAPES) {
    TT.SHAPE[s.id] = s;
    s.outline = s.outline || s.parts[0];
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (const [x, y] of s.outline) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    s.bbox = { minX, maxX, minY, maxY, w: maxX - minX, h: maxY - minY };
    let area = 0;
    for (const p of s.parts) {
      for (let i = 0; i < p.length; i++) {
        const a = p[i], b = p[(i + 1) % p.length];
        area += a[0] * b[1] - b[0] * a[1];
      }
    }
    s.area = Math.abs(area / 2);
    if (s.face) s.faceAt = { x: s.face[0], y: s.face[1], s: s.face[2] };
    else s.faceAt = { x: (minX + maxX) / 2, y: (minY + maxY) / 2, s: TT.clamp(Math.min(s.bbox.w, s.bbox.h) * 0.62, 0.34, 0.62) };
    let tx0 = 1e9, tx1 = -1e9;
    for (const [x, y] of s.outline) if (Math.abs(y - maxY) < 1e-6) { tx0 = Math.min(tx0, x); tx1 = Math.max(tx1, x); }
    s.top = tx1 > tx0 ? [tx0, tx1] : null;
  }

  // ---------- themes (unlocked by best height, any mode) ----------
  TT.THEMES = [
    {
      id: 'gumdrop', name: 'Gumdrop', unlock: 0, bunlock: 0, style: 'candy',
      sky: ['#5fc2ff', '#d9f3ff'], far: ['#a9dcf5', '#8ccbe8'], sun: '#fff1a8',
      sea: ['#29b6c9', '#0d7f99'], foam: '#e9fbff',
      plinth: ['#ff8fab', '#e86a8a'], frost: '#fff6fa',
      colors: ['#ff6b8b', '#ffb648', '#5ccf8a', '#4cb8ff', '#a98bff', '#ffd84d'],
      ink: '#2b1b2e',
    },
    {
      id: 'toybox', name: 'Toybox', unlock: 10, bunlock: 8, style: 'brick',
      sky: ['#ff9f5a', '#ffe3bf'], far: ['#f6b98d', '#e9a07a'], sun: '#fff4d0',
      sea: ['#2f8fd8', '#1a5ea8'], foam: '#e8f4ff',
      plinth: ['#4f5b6b', '#394350'], frost: '#ffc300',
      colors: ['#e63946', '#1d6fe0', '#ffc300', '#2bb24c', '#ff7f11'],
      ink: '#1b1b24',
    },
    {
      id: 'jelly', name: 'Jelly', unlock: 20, bunlock: 15, style: 'jelly',
      sky: ['#b57cff', '#ffcde9'], far: ['#d9a8f0', '#c996e6'], sun: '#ffe9f6',
      sea: ['#ff7fb7', '#c4478a'], foam: '#ffe6f3',
      plinth: ['#7a4cc9', '#5d36a3'], frost: '#ffd1ec',
      colors: ['#ff3d7f', '#6bf07c', '#9b5cff', '#ff9f1c', '#36e0f2'],
      ink: '#2a1236',
    },
    {
      id: 'neon', name: 'Neon Night', unlock: 30, bunlock: 22, style: 'neon', night: true,
      sky: ['#090528', '#2b1160'], far: ['#22104d', '#1a0b3d'], sun: '#ff2bd6',
      sea: ['#160a3a', '#07031a'], foam: '#2bf2ff',
      plinth: ['#1a0d3f', '#120830'], frost: '#2bf2ff',
      colors: ['#ff2bd6', '#2bf2ff', '#c6ff2b', '#ffb02b', '#8a5bff'],
      ink: '#ffffff',
    },
    {
      id: 'gold', name: 'Gold Rush', unlock: 45, bunlock: 30, style: 'gold', lightClaw: true,
      sky: ['#1c2a6b', '#6b7fe0'], far: ['#3b4a9a', '#33408a'], sun: '#ffe58f',
      sea: ['#1d3c8f', '#0c1f57'], foam: '#ffe58f',
      plinth: ['#2a2350', '#1d1840'], frost: '#ffd35c',
      colors: ['#ffd35c', '#f2b33d', '#ffe58f', '#e8a23a'],
      ink: '#3a2306',
    },
  ];
  TT.THEME = {};
  for (const t of TT.THEMES) TT.THEME[t.id] = t;
})();
