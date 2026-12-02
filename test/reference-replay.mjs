// Test-only implementation of the game's discrete dynamics. Keep numerical
// ordering at impulse and integration boundaries; a different contact order
// defines a different game. No production simulation or measurement imports.
const dt = 1 / 240;
const bound = (value, min, max) => Math.max(min, Math.min(max, value));
const factorial = [1];
for (let n = 1; n <= 17; n++) factorial.push(factorial[n - 1] * n);

function trig(angle, cosine = false) {
  const turns = Math.round(angle * 0.636619772367581343);
  const x = angle - turns * 1.57079632673412561417 - turns * 6.07710050650619224932e-11;
  const square = x * x, quadrant = (turns + Number(cosine)) & 3;
  const odd = (quadrant & 1) === 0;
  const highest = odd ? 17 : 16;
  let sum = -1 / factorial[highest - 2] + square / factorial[highest];
  for (let n = highest - 4; n >= 2; n -= 2) {
    sum = (Math.floor(n / 2) % 2 ? -1 : 1) / factorial[n] + square * sum;
  }
  const magnitude = odd ? x + x * square * sum : 1 + square * sum;
  return quadrant < 2 ? magnitude : -magnitude;
}

function makeBar(data, x, y, angle) {
  const length = data.length / 1000, r = data.radius / 1000;
  const m = (2 * r * length + Math.PI * r * r) * data.density;
  const dx = trig(angle, true) * length / 2, dy = trig(angle) * length / 2;
  return {
    x: x + dx,
    y: y + dy,
    dx,
    dy,
    angle,
    length,
    r,
    m,
    im: 1 / m,
    ii: 12 / (m * (length * length + 4 * r * r)),
    vx: 0,
    vy: 0,
    spin: 0,
    touch: false,
  };
}

function ground(c, x) {
  if (x < 0) return [0, 0];
  const u = (x * 1000) / c.spacing, cell = Math.floor(u), period = c.heights.length - 1;
  if (c.repeats && cell >= period * c.repeats) return [c.repeats * c.rise / 1000, 0];
  const a = c.heights[cell % period], b = c.heights[cell % period + 1];
  if (a === null || b === null) return [-3, 0];
  return [(a + (b - a) * (u - cell) + Math.floor(cell / period) * c.rise) / 1000, (b - a) / c.spacing];
}

function push(body, x, y, jx, jy) {
  body.vx += jx * body.im;
  body.vy += jy * body.im;
  body.spin += (x * jy - y * jx) * body.ii;
}

function pin(p, b, l) {
  const fraction = 2 * l.attach / 1000 - 1;
  const px = p.dx * fraction, py = p.dy * fraction, bx = -b.dx, by = -b.dy;
  const ux = b.vx - by * b.spin - p.vx + py * p.spin + (b.x + bx - p.x - px) * 34;
  const uy = b.vy + bx * b.spin - p.vy - px * p.spin + (b.y + by - p.y - py) * 34;
  const inverse = b.im + p.im;
  const xx = inverse + py * py * p.ii + by * by * b.ii;
  const yy = inverse + px * px * p.ii + bx * bx * b.ii;
  const xy = -px * py * p.ii - bx * by * b.ii, det = xx * yy - xy * xy;
  const jx = bound((xy * uy - yy * ux) / det, -2, 2);
  const jy = bound((xy * ux - xx * uy) / det, -2, 2);
  push(b, bx, by, jx, jy);
  push(p, px, py, -jx, -jy);
  const angle = b.angle - p.angle;
  const excess = angle - bound(angle, l.min_angle_mrad / 1000, l.max_angle_mrad / 1000);
  const correction = b.spin - p.spin + excess * 35;
  if (excess * correction > 0) {
    const stop = bound(-correction / (p.ii + b.ii), -1, 1);
    b.spin += stop * b.ii;
    p.spin -= stop * p.ii;
  }
}

function collide(b, x, y, nx, ny, depth, friction) {
  if (depth <= 0) return false;
  const moment = x * ny - y * nx, tangent = x * nx + y * ny;
  const speedX = b.vx - y * b.spin, speedY = b.vy + x * b.spin;
  const normal = bound(
    (Math.min(0.65, depth * 45) - speedX * nx - speedY * ny) / (b.im + moment * moment * b.ii),
    0,
    2,
  );
  push(b, x, y, nx * normal, ny * normal);
  const slip = (b.vx - y * b.spin) * ny - (b.vy + x * b.spin) * nx;
  const tangential = bound(-slip / (b.im + tangent * tangent * b.ii), -friction * normal, friction * normal);
  push(b, x, y, ny * tangential, -nx * tangential);
  return true;
}

function motorStep(g, bars, substep, cap) {
  const phase = substep * dt * g.controller.base_freq_mhz * Math.PI / 500;
  const delta = bars.map(() => 0);
  const motors = g.body.limbs.map((l, i) => {
    const j = g.controller.joints[i], b = bars[i + 1], p = bars[l.parent];
    const signal = j.offset_mrad + j.amp_mrad * trig(phase + j.phase_mrad / 1000) +
      j.harm2_amp_mrad * trig(2 * phase + j.harm2_phase_mrad / 1000) + (b.touch ? j.ground_gain : 0);
    const desired = bound(signal, l.min_angle_mrad, l.max_angle_mrad) / 1000;
    const torque = bound(
      9 * (desired - (b.angle - p.angle)) - 0.35 * (b.spin - p.spin),
      -l.max_torque / 1000,
      l.max_torque / 1000,
    );
    delta[i + 1] += torque * dt * b.ii;
    delta[l.parent] -= torque * dt * p.ii;
    return { torque, b, p, parent: l.parent };
  });
  const demand = motors.reduce(
    (total, { torque, b, p, parent }, i) =>
      total + Math.abs(torque) * (Math.abs(b.spin - p.spin) + Math.abs(delta[i + 1] - delta[parent])),
    0,
  );
  const scale = Math.min(1, cap / Math.max(1e-12, demand));
  for (const { torque, b, p } of motors) {
    b.spin += (torque * scale) * dt * b.ii;
    p.spin -= (torque * scale) * dt * p.ii;
  }
}

export function referenceReplay(g, c, s) {
  const root = g.body.root, limbs = g.body.limbs;
  const bars = [makeBar(root, root.x / 1000, root.y / 1000, root.angle_mrad / 1000)];
  for (const l of limbs) {
    const p = bars[l.parent], f = 2 * l.attach / 1000 - 1;
    bars.push(makeBar(l, p.x + f * p.dx, p.y + f * p.dy, p.angle + l.rest_angle_mrad / 1000));
  }
  const mass = bars.reduce((total, b) => total + b.m, 0);
  const com = (axis) => bars.reduce((total, b) => total + b[axis] * b.m, 0) / mass;
  const start = com('x'), contacts = new Set(), samples = [];
  const extrema = limbs.map((l) => [l.rest_angle_mrad / 1000, l.rest_angle_mrad / 1000]);
  const touches = limbs.map(() => []);
  const ceiling = s.ceiling ?? c.ceiling;
  for (let tick = 1; tick <= s.ticks; tick++) {
    for (let sub = 0; sub < 4; sub++) {
      motorStep(g, bars, (tick - 1) * 4 + sub, s.max_power);
      for (const b of bars) {
        b.vy -= c.gravity * dt;
        b.touch = false;
      }
      for (let sweep = 0; sweep < 3; sweep++) {
        limbs.forEach((l, i) => pin(bars[l.parent], bars[i + 1], l));
        bars.forEach((b, i) => {
          for (const fraction of [-1, 0, 1]) {
            const x = fraction * b.dx, y = fraction * b.dy;
            const [h, slope] = ground(c, b.x + x), divisor = Math.sqrt(1 + slope * slope);
            const nx = -slope / divisor, ny = 1 / divisor;
            if (collide(b, x - nx * b.r, y - ny * b.r, nx, ny, b.r - (b.y + y - h) / divisor, c.friction)) {
              b.touch = true;
              if (i) contacts.add(i);
            }
            if (ceiling) collide(b, x, y + b.r, 0, -1, b.y + y + b.r - ceiling / 1000, c.friction);
          }
        });
      }
      for (const b of bars) {
        const factor = Math.min(1, 12 / (Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1));
        b.vx *= factor;
        b.vy *= factor;
        b.spin = bound(b.spin, -20, 20);
        b.x += dt * b.vx;
        b.y += dt * b.vy;
        b.angle += dt * b.spin;
        b.dx = trig(b.angle, true) * b.length / 2;
        b.dy = trig(b.angle) * b.length / 2;
        if (!Number.isFinite(b.x + b.y + b.angle) || b.y - Math.abs(b.dy) - b.r < -2) {
          return { accepted: false, ticks: tick - 1, reason: 'unstable' };
        }
      }
    }
    if (bars[0].y < ground(c, bars[0].x)[0] - 0.03) {
      return { accepted: false, ticks: tick - 1, reason: 'buried' };
    }
    for (const [i, l] of limbs.entries()) {
      const b = bars[i + 1], p = bars[l.parent], f = l.attach / 500 - 1, angle = b.angle - p.angle;
      const dx = p.x + f * p.dx - (b.x - b.dx), dy = p.y + f * p.dy - (b.y - b.dy);
      if (
        dx * dx + dy * dy > 0.04 * 0.04 || angle * 1000 < l.min_angle_mrad - 600 ||
        angle * 1000 > l.max_angle_mrad + 600
      ) {
        return { accepted: false, ticks: tick - 1, reason: 'joint' };
      }
      extrema[i][0] = Math.min(extrema[i][0], angle);
      extrema[i][1] = Math.max(extrema[i][1], angle);
      if (b.touch) touches[i].push(tick);
    }
    if (tick % 30 === 0) {
      samples.push([Math.round((com('x') - start) * 1000 / 50) * 50, Math.round(com('y') * 20) * 50]);
    }
  }
  const distance = Math.floor((com('x') - start) * 1000);
  const tail = Math.floor(Math.min(...bars.map((b) => (b.x - Math.abs(b.dx) - b.r) * 1000)));
  const active = g.controller.joints.filter((j, i) =>
    j.amp_mrad >= 300 && (extrema[i][1] - extrema[i][0]) * 1000 >= s.min_swing_mrad
  );
  const phase = active.some((a) =>
    active.some((b) => {
      const delta = Math.abs(a.phase_mrad - b.phase_mrad) % 6283;
      return Math.min(delta, 6283 - delta) >= 900;
    })
  );
  const half = Math.floor(samples.length / 2);
  const repeated = touches.filter((ticks) => {
    const bins = Array.from(
      { length: samples.length },
      (_, i) => ticks.filter((t) => t > 30 * i && t <= 30 * (i + 1)).length,
    );
    return Math.max(...bins.slice(0, half)) >= 3 && Math.max(...bins.slice(half)) >= 3;
  }).length;
  const forward = samples.map(([x], i) => x > (i ? samples[i - 1][0] : 0));
  const early = forward.slice(0, half).filter(Boolean).length,
    late = forward.slice(half).filter(Boolean).length;
  const accepted = active.length >= s.min_active && phase &&
    active.filter((j) => j.harm2_amp_mrad >= 80).length >= s.min_harmonics &&
    distance >= s.target_mm && (s.min_tail_x === null || tail >= s.min_tail_x) &&
    repeated >= s.min_feet && (s.max_feet === null || contacts.size <= s.max_feet) &&
    early + late >= s.min_advances && Math.min(early, late) >= Math.ceil(s.min_advances / 4);
  return { accepted, ticks: s.ticks, distance, tail, feet: contacts.size, advances: early + late, samples };
}
