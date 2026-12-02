// Planar rigid bars in SI units. The same ordered impulses advance the local
// judge and the exhibit. Only the boundary (genome, course, results) uses mm.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const dt = 1 / 240;
// Engines may choose different native transcendental approximations. Reduce
// to [-pi/4,pi/4] with split pi/2, then use separately rounded binary64
// arithmetic in the Taylor series. Quarter-turn 1 selects cosine.
export function wave(angle, quarterTurn = 0) {
  const k = Math.round(angle * 0.636619772367581343);
  const x = angle - k * 1.57079632673412561417 - k * 6.07710050650619224932e-11;
  const z = x * x,
    quadrant = (k + quarterTurn) & 3;
  const value =
    quadrant & 1
      ? 1 +
        z *
          (-1 / 2 +
            z *
              (1 / 24 +
                z *
                  (-1 / 720 +
                    z *
                      (1 / 40320 +
                        z *
                          (-1 / 3628800 +
                            z * (1 / 479001600 + z * (-1 / 87178291200 + z / 20922789888000)))))))
      : x +
        x *
          z *
          (-1 / 6 +
            z *
              (1 / 120 +
                z *
                  (-1 / 5040 +
                    z *
                      (1 / 362880 +
                        z *
                          (-1 / 39916800 +
                            z * (1 / 6227020800 + z * (-1 / 1307674368000 + z / 355687428096000)))))));
  return quadrant < 2 ? value : -value;
}
export function surface(course, x) {
  const mm = x * 1000;
  if (mm < 0) return { height: 0, slope: 0 };
  const u = mm / course.spacing;
  const col = Math.floor(u);
  const n = course.heights.length - 1;
  if (course.repeats && col >= course.repeats * n)
    return { height: (course.repeats * course.rise) / 1000, slope: 0 };
  const i = col % n,
    a = course.heights[i],
    b = course.heights[i + 1];
  if (a === null || b === null) return { height: -3, slope: 0 };
  return {
    height: (a + (b - a) * (u - col) + Math.floor(col / n) * course.rise) / 1000,
    slope: (b - a) / course.spacing,
  };
}
function segment(spec, x, y, a) {
  const l = spec.length / 1000,
    r = spec.radius / 1000;
  const m = (2 * r * l + Math.PI * r * r) * spec.density;
  return {
    x: x + (wave(a, 1) * l) / 2,
    y: y + (wave(a) * l) / 2,
    a,
    l,
    r,
    m,
    im: 1 / m,
    ii: 12 / (m * (l * l + 4 * r * r)),
    vx: 0,
    vy: 0,
    w: 0,
    rx: (wave(a, 1) * l) / 2,
    ry: (wave(a) * l) / 2,
    touch: false,
  };
}
export function buildBody(genome) {
  const root = genome.body.root;
  const bodies = [segment(root, root.x / 1000, root.y / 1000, root.angle_mrad / 1000)];
  for (const limb of genome.body.limbs) {
    const p = bodies[limb.parent],
      along = (2 * limb.attach) / 1000 - 1;
    bodies.push(segment(limb, p.x + along * p.rx, p.y + along * p.ry, p.a + limb.rest_angle_mrad / 1000));
  }
  return bodies;
}
export function endpoints(b) {
  return [b.x - b.rx, b.y - b.ry, b.x + b.rx, b.y + b.ry];
}
export function center(bodies) {
  let x = 0,
    y = 0,
    m = 0;
  for (const b of bodies) {
    x += b.x * b.m;
    y += b.y * b.m;
    m += b.m;
  }
  return [x / m, y / m];
}
function impulse(b, x, y, jx, jy) {
  b.vx += jx * b.im;
  b.vy += jy * b.im;
  b.w += (x * jy - y * jx) * b.ii;
}
function hinge(p, b, along) {
  const ax = p.rx * along,
    ay = p.ry * along,
    bx = -b.rx,
    by = -b.ry;
  const dx = (b.x + bx - p.x - ax) * 34,
    dy = (b.y + by - p.y - ay) * 34;
  const vx = b.vx - by * b.w - p.vx + ay * p.w + dx,
    vy = b.vy + bx * b.w - p.vy - ax * p.w + dy;
  const m = p.im + b.im,
    xx = m + ay * ay * p.ii + by * by * b.ii,
    yy = m + ax * ax * p.ii + bx * bx * b.ii;
  const xy = -ax * ay * p.ii - bx * by * b.ii,
    det = xx * yy - xy * xy;
  const jx = clamp((xy * vy - yy * vx) / det, -2, 2),
    jy = clamp((xy * vx - xx * vy) / det, -2, 2);
  impulse(b, bx, by, jx, jy);
  impulse(p, ax, ay, -jx, -jy);
}
function contact(b, x, y, nx, ny, depth, friction) {
  if (depth <= 0) return false;
  const rn = x * ny - y * nx,
    rt = x * nx + y * ny;
  const vx = b.vx - y * b.w,
    vy = b.vy + x * b.w;
  const j = clamp((Math.min(0.65, depth * 45) - vx * nx - vy * ny) / (b.im + rn * rn * b.ii), 0, 2);
  impulse(b, x, y, nx * j, ny * j);
  const slip = (b.vx - y * b.w) * ny - (b.vy + x * b.w) * nx;
  const f = clamp(-slip / (b.im + rt * rt * b.ii), -friction * j, friction * j);
  impulse(b, x, y, ny * f, -nx * f);
  return true;
}
// Stop gross constraint failure before it can contribute to a finish.
export function stabilityFailure(bodies, limbs, course) {
  const spine = bodies[0];
  if (spine.y < surface(course, spine.x).height - 0.03)
    return 'spine submerged more than 30 mm in solid terrain';
  for (let i = 0; i < limbs.length; i++) {
    const l = limbs[i],
      b = bodies[i + 1],
      p = bodies[l.parent],
      a = l.attach / 500 - 1;
    const dx = p.x + a * p.rx - (b.x - b.rx),
      dy = p.y + a * p.ry - (b.y - b.ry);
    if (dx * dx + dy * dy > 0.04 * 0.04) return 'pin ' + (i + 1) + ' separated by more than 40 mm';
    const angle = (b.a - p.a) * 1000;
    if (angle < l.min_angle_mrad - 600 || angle > l.max_angle_mrad + 600)
      return 'joint ' + (i + 1) + ' exceeded its stop by over 600 mrad';
  }
  return '';
}
export function makeRun(genome, course, spec) {
  const bodies = buildBody(genome),
    start = center(bodies),
    joints = genome.controller.joints;
  const limits = genome.body.limbs;
  const torque = new Array(joints.length).fill(0);
  const motorDelta = new Float64Array(bodies.length);
  const angles = limits.map((l) => [l.rest_angle_mrad / 1000, l.rest_angle_mrad / 1000]);
  const contactTicks = new Uint8Array(limits.length);
  const run = {
    bodies,
    start,
    tick: 0,
    energy: 0,
    peakPower: 0,
    torque,
    distance: 0,
    tail: 0,
    failed: '',
    contacts: new Set(),
    supportWindows: limits.map(() => []),
    angles,
    samples: [],
  };
  run.step = () => {
    if (run.failed || run.tick >= spec.ticks) return;
    for (let sub = 0; sub < 4; sub++) {
      const phase = ((run.tick * 4 + sub) * dt * genome.controller.base_freq_mhz * Math.PI) / 500;
      let demand = 0;
      motorDelta.fill(0);
      for (let i = 0; i < joints.length; i++) {
        const j = joints[i],
          l = limits[i],
          b = bodies[i + 1],
          p = bodies[l.parent];
        const target =
          clamp(
            j.offset_mrad +
              j.amp_mrad * wave(phase + j.phase_mrad / 1000) +
              j.harm2_amp_mrad * wave(2 * phase + j.harm2_phase_mrad / 1000) +
              (b.touch ? j.ground_gain : 0),
            l.min_angle_mrad,
            l.max_angle_mrad,
          ) / 1000;
        const error = target - (b.a - p.a);
        torque[i] = clamp(9 * error - 0.35 * (b.w - p.w), -l.max_torque / 1000, l.max_torque / 1000);
        // Bound work even when a motor starts from rest and accelerates this step.
        motorDelta[i + 1] += torque[i] * dt * b.ii;
        motorDelta[l.parent] -= torque[i] * dt * p.ii;
      }
      for (let i = 0; i < joints.length; i++) {
        const parent = limits[i].parent;
        demand +=
          Math.abs(torque[i]) *
          (Math.abs(bodies[i + 1].w - bodies[parent].w) + Math.abs(motorDelta[i + 1] - motorDelta[parent]));
      }
      const powerScale = Math.min(1, spec.max_power / Math.max(1e-12, demand));
      let workRate = 0;
      for (let i = 0; i < joints.length; i++) {
        const parent = limits[i].parent,
          initial = bodies[i + 1].w - bodies[parent].w;
        const final = initial + (motorDelta[i + 1] - motorDelta[parent]) * powerScale;
        // Integrate absolute angular speed along the motor impulse, including
        // the two triangles when the hinge reverses during this substep.
        const mean =
          initial * final < 0
            ? (initial * initial + final * final) / (2 * Math.abs(final - initial))
            : (Math.abs(initial) + Math.abs(final)) / 2;
        workRate += Math.abs(torque[i]) * powerScale * mean;
      }
      for (let i = 0; i < joints.length; i++) {
        const b = bodies[i + 1],
          p = bodies[limits[i].parent];
        torque[i] *= powerScale;
        b.w += torque[i] * dt * b.ii;
        p.w -= torque[i] * dt * p.ii;
      }
      run.energy += workRate * dt;
      run.peakPower = Math.max(run.peakPower, demand * powerScale);
      for (const b of bodies) {
        b.vy -= course.gravity * dt;
        b.touch = false;
      }
      for (let iter = 0; iter < 3; iter++) {
        for (let i = 0; i < limits.length; i++) {
          const l = limits[i],
            p = bodies[l.parent],
            b = bodies[i + 1],
            angle = b.a - p.a;
          hinge(p, b, (2 * l.attach) / 1000 - 1);
          const error = angle - clamp(angle, l.min_angle_mrad / 1000, l.max_angle_mrad / 1000);
          if (error && error * (b.w - p.w + error * 35) > 0) {
            const j = clamp(-(b.w - p.w + error * 35) / (p.ii + b.ii), -1, 1);
            b.w += j * b.ii;
            p.w -= j * p.ii;
          }
        }
        for (const [i, b] of bodies.entries()) {
          for (const f of [-1, 0, 1]) {
            const x = b.rx * f,
              y = b.ry * f,
              s = surface(course, b.x + x);
            const norm = Math.sqrt(1 + s.slope * s.slope),
              nx = -s.slope / norm,
              ny = 1 / norm;
            if (
              contact(
                b,
                x - nx * b.r,
                y - ny * b.r,
                nx,
                ny,
                b.r - (b.y + y - s.height) / norm,
                course.friction,
              )
            ) {
              b.touch = true;
              if (i) run.contacts.add(i);
            }
            if (course.ceiling)
              contact(b, x, y + b.r, 0, -1, b.y + y + b.r - course.ceiling / 1000, course.friction);
          }
        }
      }
      for (const b of bodies) {
        const ratio = Math.min(1, 12 / (Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1));
        b.vx *= ratio;
        b.vy *= ratio;
        b.w = clamp(b.w, -20, 20);
        b.x += dt * b.vx;
        b.y += dt * b.vy;
        b.a += dt * b.w;
        b.rx = (wave(b.a, 1) * b.l) / 2;
        b.ry = (wave(b.a) * b.l) / 2;
        if (!Number.isFinite(b.x + b.y + b.a) || b.y - Math.abs(b.ry) - b.r < -2) {
          run.failed = 'fell below pit floor or became unstable';
          return;
        }
      }
    }
    run.failed = stabilityFailure(bodies, limits, course);
    if (run.failed) return;
    run.tick++;
    for (let i = 0; i < limits.length; i++) {
      if (bodies[i + 1].touch) contactTicks[i]++;
      if (run.tick % 30 === 0) {
        run.supportWindows[i].push(contactTicks[i] >= 3);
        contactTicks[i] = 0;
      }
      const angle = bodies[i + 1].a - bodies[limits[i].parent].a;
      angles[i][0] = Math.min(angles[i][0], angle);
      angles[i][1] = Math.max(angles[i][1], angle);
    }
    const [x, y] = center(bodies);
    run.distance = (x - start[0]) * 1000;
    run.tail = Math.min(...bodies.map((b) => (b.x - Math.abs(b.rx) - b.r) * 1000));
    if (run.tick % 30 === 0) run.samples.push([Math.round(run.distance / 50) * 50, Math.round(y * 20) * 50]);
  };
  return run;
}
export function simulate(genome, course, spec) {
  const run = makeRun(genome, course, spec);
  for (let t = 0; t < spec.ticks && !run.failed; t++) run.step();
  return run;
}
