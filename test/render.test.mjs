import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

// A recording 2D context: every method call is logged with the transform state it ran under.
function recorder() {
  const calls = [], gradients = [];
  const state = { tx: 0, ty: 0, angle: 0, flip: 1 }, stack = [];
  const target = {
    globalAlpha: 1,
    save() { stack.push({ ...state, alpha: target.globalAlpha }); },
    restore() { const s = stack.pop(); Object.assign(state, s); target.globalAlpha = s.alpha; },
    translate(x, y) { state.tx += x; state.ty += y; },
    rotate(a) { state.angle += a; },
    scale(x, y) { if (y < 0) state.flip *= -1; },
    createLinearGradient(...a) { const g = { kind: 'linear', a, stops: [], addColorStop(o, c) { this.stops.push([o, c]); } }; gradients.push(g); return g; },
    createRadialGradient(...a) { const g = { kind: 'radial', a, stops: [], addColorStop(o, c) { this.stops.push([o, c]); } }; gradients.push(g); return g; },
  };
  const ctx = new Proxy(target, {
    get(t, k) {
      if (k in t) return t[k];
      return (...args) => calls.push({ fn: k, args, at: { ...state }, fill: t.fillStyle, alpha: t.globalAlpha });
    },
  });
  return { ctx, calls, gradients };
}
globalThis.Path2D ??= class { moveTo() {} lineTo() {} closePath() {} };
const { drawLimb, drawPin, drawScene, shadowFor, tones, mix, hash } = await import('../src/render.js');
const flat = { spacing: 100, heights: [0, 0, 0], rise: 0, repeats: 0 };

test('a limb is a lit capsule spanning exactly its two joint centres at the physical width', () => {
  const { ctx, calls, gradients } = recorder();
  drawLimb(ctx, 10, 20, 40, 60, 6, '#497670');
  const arcs = calls.filter((c) => c.fn === 'arc');
  // Outline capsule then fill capsule: two semicircles each, at x=0 and x=len along the segment.
  assert.equal(arcs.length, 4);
  assert.deepEqual(arcs.map((c) => c.args[0]), [0, 50, 0, 50]);
  assert.deepEqual(arcs.map((c) => c.args[2]), [7, 7, 5.5, 5.5]);
  for (const c of arcs) {
    assert.equal(c.at.tx, 10);
    assert.equal(c.at.ty, 20);
    assert.ok(Math.abs(c.at.angle - Math.atan2(40, 30)) < 1e-12);
  }
  assert.equal(calls.find((c) => c.fn === 'fill').fill, tones('#497670').outline);
  assert.equal(gradients.length, 1);
  assert.ok(gradients[0].stops.some(([, c]) => c === '#497670'), 'the specimen colour stays the body tone');
  // Same size and colour reuses the cached gradient.
  drawLimb(ctx, 0, 0, 5, 5, 6, '#497670');
  assert.equal(gradients.length, 1);
  // Thin limbs keep the former minimum sizes.
  const thin = recorder();
  drawLimb(thin.ctx, 0, 0, 10, 0, 0.5, '#b3713d');
  assert.deepEqual(thin.calls.filter((c) => c.fn === 'arc').map((c) => c.args[2]), [2, 2, 1, 1]);
});

test('the highlight stays on the upper side for segments pointing backwards', () => {
  const back = recorder();
  drawLimb(back.ctx, 50, 0, 0, 0, 6, '#497670');
  assert.equal(back.calls.find((c) => c.fn === 'arc').at.flip, -1);
  const fwd = recorder();
  drawLimb(fwd.ctx, 0, 0, 50, 0, 6, '#497670');
  assert.equal(fwd.calls.find((c) => c.fn === 'arc').at.flip, 1);
});

test('hinge pins keep their sizes and sit on the joint centre', () => {
  const { ctx, calls } = recorder();
  drawPin(ctx, 12, 34, 10);
  const arcs = calls.filter((c) => c.fn === 'arc');
  assert.ok(Math.abs(arcs[0].args[2] - 10 * 0.53) < 1e-9);
  assert.ok(Math.abs(arcs[1].args[2] - 10 * 0.21) < 1e-9);
  for (const c of arcs) assert.deepEqual([c.at.tx, c.at.ty], [12, 34]);
});

test('contact shadows sit on the ground below a segment, fade with height and vanish over pits', () => {
  const touching = shadowFor(0.1, 0.02, 0.3, 0.02, 0.02, flat);
  assert.equal(touching.y, 0);
  assert.ok(Math.abs(touching.x - 0.2) < 1e-12);
  assert.equal(touching.alpha, 0.5);
  const raised = shadowFor(0.1, 0.17, 0.3, 0.17, 0.02, flat);
  assert.ok(raised.alpha < touching.alpha && raised.half > touching.half);
  assert.equal(shadowFor(0.1, 0.6, 0.3, 0.6, 0.02, flat), null);
  assert.equal(shadowFor(0.1, 0.02, 0.3, 0.02, 0.02, { ...flat, heights: [0, null, 0] }), null);
});

test('a lane draws every segment once at its physical endpoints, with shadows only for the live body', () => {
  const { ctx, calls } = recorder();
  const scale = 100, X = (x) => x * scale, Y = (y) => 100 - y * scale;
  const parts = [[0.1, 0.2, 0.4, 0.2, 0.03], [0.4, 0.2, 0.5, 0.02, 0.02]];
  const ghost = parts.map(([a, b, c, d, r]) => [a - 0.05, b, c - 0.05, d, r]);
  drawScene(ctx, { w: 200, h: 140, off: 0, course: flat, tint: '#6c8951', X, Y, left: 0, scale, idx: 0,
    bodies: [{ parts: ghost, alpha: 0.23 }, { parts, alpha: 1 }] });
  const outlines = calls.filter((c) => c.fn === 'arc' && c.fill === tones('#6c8951').outline && c.args[0] === 0);
  const origins = outlines.map((c) => [+c.at.tx.toFixed(6), +c.at.ty.toFixed(6), c.alpha]);
  for (const [a, b, , , ] of parts) assert.ok(origins.some(([x, y, al]) => x === +X(a).toFixed(6) && y === +Y(b).toFixed(6) && al === 1));
  for (const [a, b] of ghost) assert.ok(origins.some(([x, y, al]) => x === +X(a).toFixed(6) && y === +Y(b).toFixed(6) && al === 0.23));
  assert.equal(outlines.length, 4);
  const shadows = calls.filter((c) => c.fn === 'arc' && c.args[2] === 1 && c.args[0] === 0);
  assert.equal(shadows.length, 2, 'one shadow per live segment');
});

test('colour helpers and ground texture are deterministic', () => {
  assert.equal(mix('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(tones('#497670'), tones('#497670'));
  for (let k = -50; k < 50; k++) {
    const v = hash(k);
    assert.ok(v >= 0 && v < 1);
    assert.equal(hash(k), v);
  }
});

test('the replay and hero use the shared renderer and cap the pixel ratio at 2', () => {
  const main = readFileSync('src/main.js', 'utf8');
  assert.match(main, /from '\.\/render\.js'/);
  assert.match(main, /Math\.min\(2, devicePixelRatio\)/);
  assert.match(main, /drawScene\(ctx,/);
});

test('specimen thumbnails use lit segments and metal pins with unchanged segment geometry', async () => {
  const { plate } = await import('../tools/make-thumbs.mjs');
  const { buildBody } = await import('../src/physics.js');
  const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
  const item = read('desk/items/e014.json'), g = read('creatures/e014.json');
  const svg = plate(item, g, read('courses/' + item.spec.course + '.json'));
  assert.match(svg, /<linearGradient id="lit"/);
  assert.match(svg, /<radialGradient id="pin"/);
  const rects = [...svg.matchAll(/<g transform="translate\([-\d.]+ [-\d.]+\) rotate\([-\d.]+\)"><rect x="([-\d.]+)" y="[-\d.]+" width="([\d.]+)" height="([\d.]+)" rx="[\d.]+" fill="url\(#litf?\)"/g)];
  const body = buildBody(g);
  assert.equal(rects.length, body.length);
  // Every segment keeps its length-to-radius proportion from the genome.
  const ratios = rects.map((m) => (+m[2] - +m[3]) / (+m[3] / 2)).reverse();
  body.forEach((b, i) => assert.ok(Math.abs(ratios[i] - b.l / b.r) < 0.05 * (b.l / b.r) + 0.05, 'segment ' + i));
});
