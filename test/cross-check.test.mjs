// Independent compliant-body reference. Its pin and floor forces are springs
// and dashpots, so it shares neither contact impulses nor hinge equations.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRun } from '../src/physics.js';
const flat = { heights: [0, 0], spacing: 55, rise: 0, gravity: 9.81, friction: 0.85 };
function reference(g, ticks) {
  const root = g.body.root,
    l = g.body.limbs[0],
    half = root.length / 2000;
  const specs = [root, l],
    angle = l.rest_angle_mrad * 0.001;
  const bars = specs.map((s, i) => {
    const a = i ? angle : 0,
      len = s.length * 0.001,
      r = s.radius * 0.001;
    const m = s.density * (2 * r * len + Math.PI * r * r),
      massMoment = (m * (len ** 2 + 4 * r * r)) / 12;
    return {
      x: i ? half * 2 + (Math.cos(a) * len) / 2 : half,
      y: root.y / 1000 + (i ? (Math.sin(a) * len) / 2 : 0),
      a,
      len,
      r,
      m,
      inertia: massMoment,
      vx: 0,
      vy: 0,
      w: 0,
    };
  });
  const [p, b] = bars,
    j = g.controller.joints[0],
    dt = 1 / 960;
  const pos = () => bars.reduce((a, b) => a + b.x * b.m, 0) / (p.m + b.m);
  const start = pos();
  let touched = false;
  for (let n = 0; n < ticks * 16; n++) {
    const pin = (o, side) => {
      const x = (side * Math.cos(o.a) * o.len) / 2,
        y = (side * Math.sin(o.a) * o.len) / 2;
      return { x, y, vx: o.vx - y * o.w, vy: o.vy + x * o.w };
    };
    const a = pin(p, 1),
      z = pin(b, -1);
    const fx = 2400 * (b.x + z.x - p.x - a.x) + 28 * (z.vx - a.vx),
      fy = 2400 * (b.y + z.y - p.y - a.y) + 28 * (z.vy - a.vy);
    const phase = n * dt * g.controller.base_freq_mhz * 0.002 * Math.PI;
    const target = (j.offset_mrad + j.amp_mrad * Math.sin(phase + j.phase_mrad * 0.001)) / 1000;
    const torque = Math.max(
      -l.max_torque * 0.001,
      Math.min(l.max_torque * 0.001, 9 * (target - (b.a - p.a)) - 0.35 * (b.w - p.w)),
    );
    const forces = [
      [fx, fy, a.x * fy - a.y * fx - torque],
      [-fx, -fy, -z.x * fy + z.y * fx + torque],
    ];
    bars.forEach((bar, i) => {
      const f = forces[i];
      for (const side of [-1, 0, 1]) {
        const tip = pin(bar, side),
          penetration = bar.r - bar.y - tip.y;
        if (penetration <= 0) continue;
        if (i) touched = true;
        const normal = Math.max(0, 8500 * penetration - 75 * tip.vy);
        const friction = Math.max(-normal * 0.85, Math.min(normal * 0.85, -60 * (tip.vx + bar.r * bar.w)));
        f[0] += friction;
        f[1] += normal;
        f[2] += tip.x * normal - (tip.y - bar.r) * friction;
      }
    });
    bars.forEach((bar, i) => {
      const [x, y, m] = forces[i];
      bar.vx += (dt * x) / bar.m;
      bar.vy += dt * (y / bar.m - 9.81);
      bar.w += (dt * m) / bar.inertia;
      bar.x += dt * bar.vx;
      bar.y += dt * bar.vy;
      bar.a += dt * bar.w;
    });
  }
  return { distance: (pos() - start) * 1000, touched };
}
test('320 generated articulated launches agree with a 16-substep compliant reference on contact and horizontal displacement', () => {
  let contacts = 0,
    airborne = 0,
    moving = 0;
  for (let i = 0; i < 320; i++) {
    const impact = i % 2 === 0,
      ticks = impact ? 19 : 4;
    const l = {
      length: 60 + ((i * 13) % 70),
      radius: 10 + (i % 5),
      density: 75 + (i % 50),
      attach: 1000,
      parent: 0,
      rest_angle_mrad: -290 - ((i * 17) % 320),
      min_angle_mrad: -1800,
      max_angle_mrad: 800,
      max_torque: 200 + (i % 250),
    };
    const j = {
      amp_mrad: 200 + (i % 300),
      offset_mrad: l.rest_angle_mrad,
      phase_mrad: (i * 73) % 3100,
      harm2_amp_mrad: 0,
      harm2_phase_mrad: 0,
      ground_gain: 0,
    };
    const g = {
      body: {
        root: {
          length: 100 + ((i * 7) % 80),
          radius: 13,
          density: 100,
          x: 0,
          y: impact ? 95 : 240,
          angle_mrad: 0,
        },
        limbs: [l],
      },
      controller: { base_freq_mhz: 1100 + ((i * 9) % 900), joints: [j] },
    };
    const r = makeRun(g, flat, { ticks, max_power: 45 });
    for (let t = 0; t < ticks; t++) r.step();
    const ref = reference(g, ticks);
    assert.equal(r.contacts.size > 0, ref.touched, 'contact case ' + i);
    assert.ok(
      Math.abs(r.distance - ref.distance) < 28,
      'displacement case ' + i + ': ' + r.distance + ' vs ' + ref.distance,
    );
    if (ref.touched) contacts++;
    else airborne++;
    if (Math.abs(ref.distance) > 3) moving++;
  }
  assert.equal(contacts, 160);
  assert.equal(airborne, 160);
  assert.ok(moving > 50);
});
test('the quarry has six 80 mm risers and a level upper bench', async () => {
  const { surface } = await import('../src/physics.js');
  const { loadCourse } = await import('../tools/desk-check/creature.mjs');
  const c = loadCourse('stone-steps');
  assert.equal(surface(c, 5.6).height, 0.48);
  assert.deepEqual(surface(c, 16), { height: 0.48, slope: 0 });
});
test('the replay uses pinned periodic functions across the full controller domain', async () => {
  const { wave } = await import('../src/physics.js');
  assert.equal(typeof wave, 'function');
  for (let count = -3000; count <= 3000; count++) {
    const a = count * 0.341;
    assert.ok(Math.abs(wave(a) - Math.sin(a)) < 5e-15);
    assert.ok(Math.abs(wave(a, 1) - Math.cos(a)) < 5e-15);
  }
  const source = (await import('node:fs')).readFileSync('src/physics.js', 'utf8');
  assert.doesNotMatch(source, /Math\.(?:sin|cos|hypot)\(/);
});
