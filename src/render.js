// Canvas 2D drawing for the field plates and the observation room. Everything here is presentation:
// segment endpoints, radii, terrain heights and lane colours arrive exactly as the physics produced them.
import { surface } from './physics.js';

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const css = ([r, g, b]) => '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
export const mix = (a, b, t) => css(hex(a).map((v, i) => v + (hex(b)[i] - v) * t));

// Lit-cylinder tones derived from one specimen colour; computed once per colour.
const toneCache = new Map();
export function tones(tint) {
  let t = toneCache.get(tint);
  if (!t) {
    t = {
      base: tint,
      light: mix(tint, '#fff6dc', 0.42),
      shine: mix(tint, '#ffffff', 0.72),
      dark: mix(tint, '#0e1712', 0.42),
      outline: mix(tint, '#16241c', 0.72),
    };
    toneCache.set(tint, t);
  }
  return t;
}

// Gradients are cached per context and keyed by size, then reused under translate/rotate.
const caches = new WeakMap();
function cache(ctx) {
  let c = caches.get(ctx);
  if (!c) caches.set(ctx, (c = new Map()));
  return c;
}
function cached(ctx, key, make) {
  const c = cache(ctx);
  let g = c.get(key);
  if (!g) {
    if (c.size > 400) c.clear();
    c.set(key, (g = make()));
  }
  return g;
}

// A rounded capsule from (0,0) to (len,0) with half-width rad, in the current transform.
function capsule(ctx, len, rad) {
  ctx.beginPath();
  ctx.arc(0, 0, rad, Math.PI / 2, (3 * Math.PI) / 2);
  ctx.arc(len, 0, rad, -Math.PI / 2, Math.PI / 2);
  ctx.closePath();
}

// One body segment: outline, lit cylinder, specular streak. Extents match the former round-capped strokes
// (outline half-width r*scale+1, fill half-width r*scale-0.5), so measured sizes read the same.
export function drawLimb(ctx, a, b, c, d, rpx, tint) {
  const t = tones(tint),
    len = Math.hypot(c - a, d - b),
    angle = Math.atan2(d - b, c - a);
  const outer = Math.max(2, rpx + 1),
    inner = Math.max(1, rpx - 0.5);
  ctx.save();
  ctx.translate(a, b);
  ctx.rotate(angle);
  // Keep the highlight on the upper side whichever way the segment points.
  if (Math.cos(angle) < 0) ctx.scale(1, -1);
  ctx.fillStyle = t.outline;
  capsule(ctx, len, outer);
  ctx.fill();
  const key = 'limb|' + tint + '|' + Math.round(inner * 2);
  ctx.fillStyle = cached(ctx, key, () => {
    const g = ctx.createLinearGradient(0, -inner, 0, inner);
    g.addColorStop(0, t.light);
    g.addColorStop(0.3, t.base);
    g.addColorStop(0.62, t.base);
    g.addColorStop(1, t.dark);
    return g;
  });
  capsule(ctx, len, inner);
  ctx.fill();
  if (inner > 2.2 && len > inner) {
    ctx.strokeStyle = t.shine;
    ctx.globalAlpha *= 0.55;
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(0.8, inner * 0.28);
    ctx.beginPath();
    ctx.moveTo(0, -inner * 0.5);
    ctx.lineTo(len, -inner * 0.5);
    ctx.stroke();
  }
  ctx.restore();
}

// A hinge pin: brushed metal boss with a darker ring and a pin hole, sizes as before.
export function drawPin(ctx, x, y, rpx) {
  const outer = Math.max(1.5, rpx * 0.53),
    hole = Math.max(0.8, rpx * 0.21);
  ctx.save();
  ctx.translate(x, y);
  const q = Math.round(outer * 2) / 2;
  ctx.fillStyle = cached(ctx, 'pin|' + q, () => {
    const g = ctx.createRadialGradient(-q * 0.35, -q * 0.4, q * 0.1, 0, 0, q);
    g.addColorStop(0, '#fffbe9');
    g.addColorStop(0.45, '#e8d9a8');
    g.addColorStop(1, '#a8976a');
    return g;
  });
  ctx.beginPath();
  ctx.arc(0, 0, outer, 0, 7);
  ctx.fill();
  if (outer > 2.5) {
    ctx.strokeStyle = '#3d4a3a';
    ctx.globalAlpha *= 0.55;
    ctx.lineWidth = Math.max(0.6, outer * 0.14);
    ctx.stroke();
    ctx.globalAlpha /= 0.55;
  }
  ctx.fillStyle = '#26332a';
  ctx.beginPath();
  ctx.arc(0, 0, hole, 0, 7);
  ctx.fill();
  if (hole > 1.6) {
    ctx.fillStyle = '#9fae96';
    ctx.beginPath();
    ctx.arc(-hole * 0.3, -hole * 0.3, hole * 0.32, 0, 7);
    ctx.fill();
  }
  ctx.restore();
}

// Soft contact shadow cast straight down onto the ground under one segment; fades and spreads with height.
export function shadowFor(ax, ay, bx, by, r, course) {
  const mx = (ax + bx) / 2,
    ground = surface(course, mx).height;
  if (ground < -2) return null;
  const lift = Math.max(0, Math.min(ay, by) - r - ground);
  const strength = Math.max(0, 1 - lift / 0.3);
  if (strength <= 0.02) return null;
  return { x: mx, y: ground, half: Math.abs(bx - ax) / 2 + r * (1.2 + lift * 6), alpha: 0.5 * strength * strength };
}
export function drawShadow(ctx, x, y, rx, ry, alpha) {
  if (rx <= 0.5 || ry <= 0.2) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(rx, ry);
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = cached(ctx, 'shadow', () => {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, 'rgba(28,36,24,1)');
    g.addColorStop(0.55, 'rgba(28,36,24,0.55)');
    g.addColorStop(1, 'rgba(28,36,24,0)');
    return g;
  });
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, 7);
  ctx.fill();
  ctx.restore();
}

// Deterministic pseudo-random value for a world cell, so ground texture stays put as the camera moves.
export const hash = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

const lanes = [
  { sky: '#e4ebdb', haze: '#f1f3e6', top: '#d2cda8', mid: '#bab693', deep: '#97946f' },
  { sky: '#eee7d4', haze: '#f7f1e2', top: '#d8cda5', mid: '#bdb18f', deep: '#998d6b' },
];

// Draws one lane (the caller clips to it): sky with horizon haze, scale grid, shaded terrain with texture, contact shadows, specimen.
export function drawScene(ctx, o) {
  const { w, h, off, course, tint, X, Y, left, scale, idx, bodies } = o;
  const pal = lanes[idx % 2];
  ctx.fillStyle = cached(ctx, 'sky|' + idx % 2 + '|' + off + '|' + h, () => {
    const g = ctx.createLinearGradient(0, off, 0, off + h);
    g.addColorStop(0, mix(pal.sky, '#c9d6cf', 0.35));
    g.addColorStop(0.62, pal.haze);
    g.addColorStop(1, pal.sky);
    return g;
  });
  ctx.fillRect(0, off, w, h);
  ctx.strokeStyle = '#44694c1c';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let m = Math.floor(left * 4); m <= (left + w / scale) * 4; m++) {
    ctx.moveTo(X(m / 4), off);
    ctx.lineTo(X(m / 4), off + h);
  }
  ctx.stroke();
  const top = [];
  for (let x = -1; x <= w + 3; x += 2) top.push(Y(surface(course, left + x / scale).height));
  const ground = new Path2D();
  ground.moveTo(-1, off + h);
  top.forEach((y, i) => ground.lineTo(-1 + i * 2, y));
  ground.lineTo(w + 3, off + h);
  ground.closePath();
  ctx.fillStyle = cached(ctx, 'ground|' + idx % 2 + '|' + off + '|' + h, () => {
    const g = ctx.createLinearGradient(0, off + h * 0.55, 0, off + h);
    g.addColorStop(0, pal.top);
    g.addColorStop(0.35, pal.mid);
    g.addColorStop(1, pal.deep);
    return g;
  });
  ctx.fill(ground);
  ctx.save();
  ctx.clip(ground);
  // Soft strata and pebbles, anchored to world coordinates.
  ctx.strokeStyle = '#6e7b5d40';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let y = off + 9; y < off + h + 20; y += 9) {
    for (let x = 0; x < w + 6; x += 6) {
      const yy = y + 3 * Math.sin(x / 50 + left + y / 30);
      if (x) ctx.lineTo(x, yy);
      else ctx.moveTo(x, yy);
    }
  }
  ctx.stroke();
  const cell = 0.035;
  for (let k = Math.floor(left / cell); k <= (left + w / scale) / cell + 1; k++) {
    const r1 = hash(k), r2 = hash(k + 0.5), r3 = hash(k + 0.25);
    const wx = (k + r1) * cell,
      g = surface(course, wx).height;
    if (g < -2) continue;
    const px = X(wx),
      py = Y(g) + 3 + r2 * (h * 0.22),
      size = 0.6 + r3 * Math.min(2.4, scale * 0.004);
    ctx.fillStyle = r2 > 0.5 ? '#6b6a4a38' : '#fffbe24d';
    ctx.beginPath();
    ctx.ellipse(px, py, size * 1.5, size, 0, 0, 7);
    ctx.fill();
  }
  ctx.restore();
  // Sunlit crest along the walking surface, then a firm edge.
  ctx.beginPath();
  top.forEach((y, i) => (i ? ctx.lineTo(-1 + i * 2, y + 1.5) : ctx.moveTo(-1, y + 1.5)));
  ctx.strokeStyle = '#fbf6dd99';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  top.forEach((y, i) => (i ? ctx.lineTo(-1 + i * 2, y) : ctx.moveTo(-1, y)));
  ctx.strokeStyle = '#5d7354';
  ctx.lineWidth = 1;
  ctx.stroke();
  if (course.ceiling) {
    const bottom = Math.max(0, Y(course.ceiling / 1000) - off);
    ctx.fillStyle = cached(ctx, 'roof|' + off + '|' + h, () => {
      const g = ctx.createLinearGradient(0, off, 0, off + h * 0.5);
      g.addColorStop(0, '#56634f');
      g.addColorStop(1, '#76866d');
      return g;
    });
    ctx.fillRect(0, off, w, bottom);
    ctx.fillStyle = '#2f3b2c55';
    ctx.fillRect(0, off + bottom - 1, w, 1);
  }
  // Shadows of the live body only (not of the reduced-motion ghosts).
  const live = bodies[bodies.length - 1];
  if (live && live.alpha === 1) {
    for (const [ax, ay, bx, by, r] of live.parts) {
      const s = shadowFor(ax, ay, bx, by, r, course);
      if (s) drawShadow(ctx, X(s.x), Y(s.y) + 0.5, s.half * scale, Math.max(2, r * scale * 0.7 + 1.5), s.alpha);
    }
  }
  for (const { parts, alpha } of bodies) {
    ctx.globalAlpha = alpha;
    for (const [ax, ay, bx, by, r] of [...parts].reverse()) {
      const a = X(ax), b = Y(ay), c = X(bx), d = Y(by);
      drawLimb(ctx, a, b, c, d, r * scale, tint);
      drawPin(ctx, a, b, r * scale);
      drawPin(ctx, c, d, r * scale);
    }
  }
  ctx.globalAlpha = 1;
}
