import { withMeasuredNote } from './measured-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fixtureSpec, referenceGenome, sample } from './fixtures.mjs';
import { compare, judge, loadCourse, readItem } from '../tools/desk-check/creature.mjs';

const calibration = { skip: !existsSync('witnesses') && 'requires the private calibration bundle' };
const flat = loadCourse('flat-beach');
function replay(g, spec = {}, course = flat) {
  const limits = { ...fixtureSpec, ...spec };
  return judge(JSON.stringify(withMeasuredNote(g, limits, course)), { item_id: g.id, spec: limits }, course);
}

test('one attachment edit at 199 and 200 thousandths is close in either direction, 201 is distinct', () => {
  const at = (attach) => {
    const g = sample();
    g.body.limbs[0].attach = attach;
    return replay(g);
  };
  const a = at(122);
  for (const delta of [199, 200, 201]) {
    const b = at(122 + delta);
    for (const [x, y] of [[a, b], [b, a]]) {
      if (delta <= 200) assert.throws(() => compare(x, y), /two altered/);
      else compare(x, y);
    }
  }
});

test('near-copy diagnostics give the scalar, measured delta and tolerance', () => {
  const a = sample(), b = sample();
  b.body.root.density += 4;
  assert.throws(() => compare(replay(a), replay(b)), /small-edit.*root.density.*4.*12/);
  b.body.root.density += 10;
  assert.throws(() => compare(replay(a), replay(b)), /two altered.*1 changed.*root.density.*14/);
});

test('shared path reports its measured maximum and includes the 100 mm sample bin', () => {
  const a = replay(sample()), b = structuredClone(a);
  b.sig.key += 'different';
  b.sig.controls = b.sig.controls.map((v) => v + 200);
  b.samples[4][1] -= 100;
  assert.throws(() => compare(a, b), /within 100 mm.*100 mm.*sample 5.*y/);
  b.samples[4][1] -= 50;
  compare(a, b);
});

test('the calibrated open design passes while the historical seed misses the open target', calibration, () => {
  const text = readFileSync('witnesses/brief-example.json', 'utf8');
  const item = readItem('desk/items', 'e004');
  const result = judge(JSON.stringify(withMeasuredNote(JSON.parse(text), item.spec, flat)), item, flat);
  for (let i = 0; i < 3; i++) {
    const g = referenceGenome(i), seed = readItem('desk/items', g.id);
    compare(result, judge(JSON.stringify(g), seed, loadCourse(g.course)));
  }
  assert.equal(item.spec.target_mm, 8000);
  assert.ok(result.stats.distance >= 8000);
  const historical = referenceGenome(0);
  historical.id = 'e004';
  assert.throws(() => judge(JSON.stringify(historical), item, flat), /6718 mm, need 8000/);
});

for (const kind of ['phase', 'harmonic']) {
  test('a driven but short-travel hinge cannot supply the only ' + kind, () => {
    const g = referenceGenome(1);
    g.course = flat.name;
    g.body.root.y = kind === 'phase' ? 185 : 186;
    const l = g.body.limbs[1];
    l.max_torque = 100;
    l.min_angle_mrad = l.rest_angle_mrad - 150;
    l.max_angle_mrad = l.rest_angle_mrad + 150;
    g.controller.joints[1].offset_mrad = l.rest_angle_mrad;
    g.controller.joints.forEach((j, i) => {
      if (kind === 'phase') j.phase_mrad = i === 1 ? 2000 : 0;
      else j.harm2_amp_mrad = i === 1 ? 150 : 0;
    });
    assert.throws(
      () => replay(g, { min_swing_mrad: 400 }),
      kind === 'phase' ? /measured.*phase separation 0.*900/ : /measured.*0 secondary rhythms.*1/,
    );
  });
}

test('a third limb that grazes the ground fails the repeated support minimum', () => {
  const g = referenceGenome(1);
  g.course = flat.name;
  const l = g.body.limbs[0];
  l.rest_angle_mrad -= 700;
  l.min_angle_mrad = l.rest_angle_mrad - 200;
  l.max_angle_mrad = l.rest_angle_mrad + 200;
  g.controller.joints[0].offset_mrad = l.rest_angle_mrad;
  assert.throws(() => replay(g, { min_feet: 3 }), /2 repeated support limbs.*3/);
  replay(g, { min_feet: 2 });
});

test('early advances cannot carry a stationary second half', () => {
  const bank = { ...flat, spacing: 200, heights: [0, 0, 0, 150, 150], rise: 150, repeats: 1 };
  assert.throws(() => replay(sample(), { min_advances: 4 }, bank), /advancing.*4 and 0.*1 in each/);
  replay(sample(), { min_advances: 4 });
});

test('a different recovery stroke can qualify on the same close body and course', calibration, () => {
  const item = readItem('desk/items', 'e004');
  const text = readFileSync('witnesses/brief-example.json', 'utf8');
  const g = JSON.parse(text), a = judge(JSON.stringify(withMeasuredNote(g, item.spec, flat)), item, flat);
  g.controller.base_freq_mhz += 140;
  g.controller.joints[1].phase_mrad += 250;
  g.controller.joints[0].harm2_amp_mrad -= 150;
  const b = judge(JSON.stringify(withMeasuredNote(g, item.spec, flat)), item, flat);
  assert.deepEqual(a.g.body, b.g.body);
  assert.equal(b.stats.distance, 8183);
  const peak = Math.max(...b.samples.flatMap((p, i) => p.map((v, k) => Math.abs(v - a.samples[i][k]))));
  assert.equal(peak, 150);
  compare(a, b);
  compare(b, a);
});

test('scalar diagnostics point to the contributor field in its original array order', () => {
  const a = sample(), b = sample();
  b.controller.base_freq_mhz += 11;
  b.controller.joints[1].phase_mrad += 15;
  assert.throws(() => compare(replay(b), replay(a)), err =>
    err.message.includes('controller.base_freq_mhz delta 11') &&
    err.message.includes('controller.joints[1].phase_mrad delta 15'));
});

function duneRecord(g, spec = readItem('desk/items', g.id).spec) {
  const course = loadCourse(g.course);
  return judge(JSON.stringify(withMeasuredNote(g, spec, course)), { item_id: g.id, spec }, course);
}

test('the 0.518 mm Dune Hopper shift still counts as one edit on the open Rolling Dunes floor', () => {
  const seed = referenceGenome(1);
  const peer = duneRecord(seed);
  const entrant = structuredClone(seed);
  entrant.id = 'e005';
  entrant.body.limbs[0].attach = 9;
  const candidate = duneRecord(entrant);
  assert.equal(candidate.stats.distance, 8956);
  for (const [a, b] of [[candidate, peer], [peer, candidate]]) {
    assert.throws(() => compare(a, b), /small-edit.*1 changed.*body\.limbs\[0\]\.attach delta 2 \(small-edit limit 50\)/);
  }
});

test('the 200-thousandth shape boundary follows the spar when it crosses another attachment', () => {
  const g = referenceGenome(1);
  const spar = g.body.limbs[0];
  Object.assign(spar, { attach: 120, rest_angle_mrad: 1570, min_angle_mrad: 1000, max_angle_mrad: 2400 });
  g.controller.joints[0].offset_mrad = 1700;
  Object.assign(g.body.limbs[1], { attach: 220, radius: 8 });
  const spec = { ...fixtureSpec, course: g.course, min_feet: 1 };
  const original = duneRecord(g, spec);
  for (const delta of [199, 200, 201]) {
    spar.attach = 120 + delta;
    const changed = duneRecord(g, spec);
    for (const [a, b] of [[original, changed], [changed, original]]) {
      if (delta <= 200) assert.throws(() => compare(a, b), /two altered.*1 changed.*attach delta/);
      else compare(a, b);
    }
  }
});

test('a reordered spar carries its child and its drive through a near match', () => {
  const g = referenceGenome(1);
  g.body.limbs.push({ ...g.body.limbs[0], parent: 1, attach: 900, length: 45, radius: 8,
    rest_angle_mrad: 0, min_angle_mrad: -600, max_angle_mrad: 600, max_torque: 110 });
  g.controller.joints.push({ ...g.controller.joints[0], amp_mrad: 0, offset_mrad: 0, harm2_amp_mrad: 0 });
  const spec = { ...fixtureSpec, course: g.course };
  const original = duneRecord(g, spec);
  const order = [2, 1, 0, 3];
  g.body.limbs = order.map(i => g.body.limbs[i]);
  g.controller.joints = order.map(i => g.controller.joints[i]);
  g.body.limbs[3].parent = 3;
  const exact = duneRecord(g, spec);
  assert.throws(() => compare(exact, original), /same powered tree/);
  g.body.limbs[2].attach = 9;
  const changed = duneRecord(g, spec);
  assert.throws(() => compare(changed, original), /small-edit.*limbs\[2\]\.attach delta 2/);
  assert.throws(() => compare(original, changed), /small-edit.*limbs\[0\]\.attach delta 2/);
});

test('both assignments of similar dorsal spars are considered with their own drives', () => {
  const g = referenceGenome(1);
  const spec = { ...fixtureSpec, course: g.course };
  for (const [attach, phase] of [[440, 10], [580, 3000]]) {
    g.body.limbs.push({ ...g.body.limbs[0], attach, length: 40, radius: 8, rest_angle_mrad: 1550,
      min_angle_mrad: 1000, max_angle_mrad: 2000, max_torque: 100 });
    g.controller.joints.push({ ...g.controller.joints[0], amp_mrad: 50, phase_mrad: phase,
      offset_mrad: 1550, harm2_amp_mrad: 20, harm2_phase_mrad: phase, ground_gain: 0 });
  }
  const original = duneRecord(g, spec);
  [g.controller.joints[3], g.controller.joints[4]] = [g.controller.joints[4], g.controller.joints[3]];
  const changed = duneRecord(g, spec);
  for (const [a, b] of [[original, changed], [changed, original]]) {
    assert.throws(() => compare(a, b), /two altered.*2 changed:.*attach delta 140.*attach delta 140/);
  }
});

test('the shared-path rule still measures the aligned body after the spar changes order', () => {
  const g = referenceGenome(1);
  const spec = { ...fixtureSpec, course: g.course };
  const original = duneRecord(g, spec);
  g.body.limbs[0].attach = 9;
  g.controller.base_freq_mhz += 140;
  g.controller.joints[1].phase_mrad += 250;
  const changed = duneRecord(g, spec);
  // Isolate the inclusive sample boundary from the solver with two eligible bodies.
  changed.samples = structuredClone(original.samples);
  changed.samples.at(-1)[0] += 100;
  for (const [a, b] of [[original, changed], [changed, original]]) {
    assert.throws(() => compare(a, b), /within 100 mm.*100 mm at sample 20 on x/);
  }
  changed.samples.at(-1)[0] += 50;
  compare(original, changed);
  compare(changed, original);
});

test('free prose requires a measured expression, including previously accepted wording', () => {
  const g = sample();
  for (const description of [
    'This creature comes from a lovely island.',
    'The little feet are a beautiful shade of red.',
    'It swings through the air on a lovely afternoon.',
    'A footnote describes a swinging pendulum.',
    'At each landing the rear foot braces against the sand.',
    'Four splayed legs sweep beneath its narrow spine.',
    'Two splayed legs sweep beneath its narrow spine.',
    'The leg moves. The leg moves. The leg moves.',
    'The leg moves. The leg moves slowly. The leg moves.',
    'The leg moves and the leg moves and the leg moves.',
    'The feet never touch the sand as the spine glides.',
    'Both feet stay clear of the ground as the spine glides.',
    'No limb touches the terrain while the spine glides.',
    'Exactly one limb touches the ground while the spine rocks.',
    'Exactly two limbs touch the ground as the spine rocks forward.',
    'The rear foot braces against the sand while the spine swings forward.',
    'The feet stay clear of the ground before landing, then brace against the sand.',
  ]) {
    assert.throws(() => judge(JSON.stringify({ ...g, description }), { item_id: g.id, spec: fixtureSpec }, flat),
      /description needs a measured sentence/);
  }
});

test('worked field notes use the historical seed without disclosing an open genome', () => {
  const g = referenceGenome(0), item = readItem('desk/items', g.id);
  const doc = readFileSync('docs/FORMAT.md', 'utf8');
  const examples = [...doc.matchAll(/^\| [^|]+ \| `((?:Through|At) tick [^`]+)` \|$/gm)].map(m => m[1]);
  assert.equal(examples.length, 3);
  for (const description of examples) {
    const result = judge(JSON.stringify({ ...g, description }), item, flat);
    assert.equal(result.stats.fieldNote, description);
  }
  for (const [wrong, expected] of [['tick 4.', 'tick 5.'], ['1878 mrad.', '1877 mrad.'], ['160 mm', '161 mm']]) {
    const original = examples.find(d => d.includes(wrong));
    assert.throws(() => judge(JSON.stringify({ ...g, description: original.replace(wrong, expected) }), item, flat),
      err => err.message.endsWith(original));
  }
  assert.throws(() => judge(JSON.stringify({ ...g, title: 'New title' }), item, flat), /description/);
});
