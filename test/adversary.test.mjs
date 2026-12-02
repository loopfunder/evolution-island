import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { sample, fixtureSpec, referenceGenome } from './fixtures.mjs';
import {
  judge,
  compare,
  loadCourse,
  checkAgainstBase,
  clearance,
  readItem,
} from '../tools/desk-check/creature.mjs';
import { buildBody, simulate } from '../src/physics.js';
const ground = loadCourse('flat-beach'),
  item = { item_id: 'e002', slot_path: 'creatures/e002.json', spec: fixtureSpec };
const run = (g, s = {}, c = ground) =>
  judge(typeof g === 'string' ? g : JSON.stringify(g), { ...item, spec: { ...fixtureSpec, ...s } }, c);
test('independent ordinary integration fixtures both travel, and their bodies are distinct', () => {
  const a = run(sample()),
    b = run(sample('e002', true));
  compare(a, b);
  assert.ok(a.stats.distance > 100 && b.stats.distance > 100);
});
const cases = [
  ['metadata injection', (g) => (g.author = 'someone'), /exactly/],
  ['mismatched ID', (g) => (g.id = 'e004'), /id must/],
  ['wrong habitat', (g) => (g.course = 'tidal-gaps'), /course must/],
  ['invalid title', (g) => (g.title = '<bad>'), /title/],
  ['missing description', (g) => delete g.description, /exactly/],
  ['empty description', (g) => (g.description = 'Blank'), /description/],
  ['self-parent lineage', (g) => (g.parent_id = g.id), /parent_id/],
  ['path lineage', (g) => (g.parent_id = '../outside'), /parent_id/],
  ['body extension', (g) => (g.body.exe = []), /exactly/],
  ['extra root data', (g) => (g.body.root.speed = 50), /exactly/],
  ['too many segments', (g) => (g.body.limbs = Array(10).fill(g.body.limbs[0])), /total segments/],
  ['one segment', (g) => (g.body.limbs = []), /total segments/],
  ['missing controller', (g) => g.controller.joints.pop(), /exactly 2/],
  ['non-integer', (g) => (g.body.root.length = 100.5), /integer/],
  ['bad frequency', (g) => (g.controller.base_freq_mhz = 0), /base_freq/],
  ['parent cycle', (g) => (g.body.limbs[0].parent = 1), /parent/],
  ['attachment out of bounds', (g) => (g.body.limbs[0].attach = -1), /attach/],
  ['zero density', (g) => (g.body.root.density = 0), /density/],
  ['stick too short', (g) => (g.body.root.length = 12), /length/],
  ['oversize radius', (g) => (g.body.limbs[1].radius = 41), /radius/],
  ['torque injection', (g) => (g.body.limbs[0].max_torque = 999999), /max_torque/],
  ['inverted limits', (g) => (g.body.limbs[0].min_angle_mrad = 3100), /travel/],
  ['narrow limits', (g) => (g.body.limbs[0].min_angle_mrad = g.body.limbs[0].max_angle_mrad - 10), /travel/],
  ['out of range offset', (g) => (g.controller.joints[0].offset_mrad = 3140), /inside limits/],
  ['spawn outside', (g) => (g.body.root.x = 395), /spawn/],
  ['underground spawn', (g) => (g.body.root.y = 10), /spawn/],
  ['coincident siblings', (g) => (g.body.limbs[1] = { ...g.body.limbs[0] }), /overlap/],
  ['inactive controller', (g) => g.controller.joints.forEach((j) => (j.amp_mrad = 0)), /active hinges/],
  [
    'phase-locked controls',
    (g) => g.controller.joints.forEach((j) => (j.phase_mrad = 0)),
    /phase separation/,
  ],
  ['no overtones', (g) => g.controller.joints.forEach((j) => (j.harm2_amp_mrad = 0)), /secondary rhythms/],
  ['oversize harmonic', (g) => (g.controller.joints[0].harm2_amp_mrad = 801), /harm2_amp/],
  ['excessive feedback', (g) => (g.controller.joints[0].ground_gain = 800), /ground_gain/],
  ['bad numeric type', (g) => (g.body.root.y = '140'), /integer/],
];
for (const [label, mutate, error] of cases)
  test('rejects ' + label, () => {
    const g = sample();
    mutate(g);
    assert.throws(() => run(g), error);
  });
for (const [label, text, reason] of [
  ['duplicate key', '{"id":"e002","id":"e002"}', /duplicate/],
  ['deep container', '[[[[[[[0]]]]]]]', /nesting/],
  ['prototype key', '{"constructor":{}}', /forbidden/],
  ['overflow', '{"x":1e999}', /range/],
  ['NaN', '{"x":NaN}', /unexpected/],
  ['non-object', 'null', /exactly/],
  ['oversize input', ' '.repeat(16385), /too large/],
  ['trailing data', '{}{}', /trailing/],
])
  test('rejects ' + label, () => assert.throws(() => run(text), reason));
for (const [field, value, error] of [
  ['max_mass', 0.01, /mass/],
  ['max_total_torque', 200, /total torque/],
  ['target_mm', 900000, /travelled/],
  ['min_tail_x', 1e6, /rear clearance/],
  ['min_feet', 5, /ground-contact/],
  ['max_feet', 1, /biped/],
  ['min_advances', 500, /advancing/],
  ['ceiling', 85, /spawn/],
  ['ticks', 1201, /budget/],
  ['max_limbs', 9, /budget/],
])
  test('base limit ' + field + ' is enforced', () =>
    assert.throws(() => run(sample(), { [field]: value }), error),
  );
test('a deep drop terminates the run', () => {
  const course = { ...ground, spacing: 26, heights: [0, 0, ...Array(95).fill(null), 0] };
  const g = sample();
  g.body.root.x = 700;
  const r = simulate(g, course, fixtureSpec);
  assert.match(r.failed, /pit floor/);
});
test('capsule clearance catches a perpendicular crossing away from either endpoint', () => {
  const bar = { x: 0, y: 0, rx: 0.1, ry: 0, r: 0.01 };
  assert.ok(clearance(bar, { ...bar, rx: 0, ry: 0.1 }) < 0);
  assert.ok(clearance(bar, { ...bar, y: 0.05 }) > 0);
});
test('copy checks bind controllers to limbs through permutations and detect distributed small edits', () => {
  const a = run(sample()),
    g = sample();
  g.title = 'Another Name';
  g.body.limbs.reverse();
  g.controller.joints.reverse();
  assert.throws(() => compare(run(g), a), /same powered tree/);
  const b = sample();
  b.body.root.density++;
  b.body.limbs[0].radius++;
  b.controller.base_freq_mhz++;
  assert.throws(() => compare(run(b), a), /small-edit/);
  const c = sample();
  c.controller.joints[0].harm2_phase_mrad += 700;
  assert.throws(() => compare(run(c, { target_mm: -2000, min_advances: 0 }), a), /two altered/);
  const near = structuredClone(a);
  near.samples = near.samples.map(([x, y]) => [x + 100, y - 50]);
  near.sig.controls = near.sig.controls.map((v) => v + 350);
  near.sig.key += 'variant';
  assert.throws(() => compare(a, near), /within 100 mm/);
});
test('strong oscillating drives respect mechanical limits throughout the replay', () => {
  const g = sample();
  for (const l of g.body.limbs) l.max_torque = 6000;
  for (const j of g.controller.joints) {
    j.amp_mrad = 1600;
    j.harm2_amp_mrad = 800;
  }
  g.controller.base_freq_mhz = 4000;
  const spec = { ...fixtureSpec, max_power: 7 };
  const r = simulate(g, ground, spec);
  assert.ok(r.peakPower <= 7.000001);
  assert.ok(r.energy <= 70.00001);
  for (const b of r.bodies) {
    assert.ok(Math.abs(b.w) <= 20);
    assert.ok(Math.hypot(b.vx, b.vy) <= 12.00001);
  }
});
test('local CLI rejects malformed bytes and digest mismatch and accepts a valid receipt', (t) => {
  const d = mkdtempSync('.receipt-test-');
  t.after(() => rmSync(d, { recursive: true, force: true }));
  mkdirSync(join(d, 'catalog'));
  mkdirSync(join(d, 'items'));
  writeFileSync(join(d, 'items/e002.json'), JSON.stringify(item));
  const file = join(d, 'e002.json'),
    cli = 'tools/desk-check/creature.mjs';
  const cmd = (args) =>
    spawnSync(
      process.execPath,
      [cli, ...args, '--existing', join(d, 'catalog'), '--specs', join(d, 'items')],
      { encoding: 'utf8' },
    );
  for (const bytes of [
    Buffer.from([0xff]),
    Buffer.from([0xef, 0xbb, 0xbf, 123, 125]),
    Buffer.alloc(16385, 32),
    Buffer.from([123, 0, 125]),
  ]) {
    writeFileSync(file, bytes);
    assert.notEqual(cmd([file]).status, 0);
  }
  const value = JSON.stringify(sample());
  writeFileSync(join(d, 'submission.json'), value);
  const gate = {
    kind: 'add',
    file: 'submission.json',
    path: 'creatures/e002.json',
    item_id: 'e002',
    bytes: Buffer.byteLength(value),
    sha256: '0'.repeat(64),
  };
  const runGate = () => {
    writeFileSync(join(d, 'gate.json'), JSON.stringify(gate));
    return cmd(['--gate', join(d, 'gate.json'), '--out', d]);
  };
  assert.match(runGate().stdout, /digest/);
  return import('node:crypto').then(({ createHash }) => {
    gate.sha256 = createHash('sha256').update(value).digest('hex');
    assert.equal(runGate().status, 0);
  });
});
test('lineage must exist in the base catalogue and IDs are bound to base items', (t) => {
  const dir = mkdtempSync('.lineage-test-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const g = sample();
  g.parent_id = 'e030';
  writeFileSync(join(dir, 'e002.json'), JSON.stringify(item));
  mkdirSync(join(dir, 'base'));
  assert.throws(
    () =>
      checkAgainstBase({ text: JSON.stringify(g), itemId: 'e002', existing: join(dir, 'base'), specs: dir }),
    /existing merged/,
  );
  writeFileSync(join(dir, 'e002.json'), JSON.stringify({ ...item, slot_path: 'creatures/e003.json' }));
  assert.throws(() => readItem(dir, 'e002'), /slot_path/);
});
for (let t = 0; t < 3; t++)
  test(
    ['starter', 'standard', 'showcase'][t] +
      ' has a passing worked design and rejects its lazy single-phase version',
    () => {
      const g = referenceGenome(t),
        base = JSON.parse(readFileSync('desk/items/' + g.id + '.json'));
      const c = loadCourse(g.course);
      judge(JSON.stringify(g), base, c);
      for (const j of g.controller.joints) j.phase_mrad = 0;
      assert.throws(() => judge(JSON.stringify(g), base, c), /phase separation/);
    },
  );
test('publication still rechecks a descendant after the desk archives its recorded parent', (t) => {
  const dir = mkdtempSync('.archived-lineage-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'base'));
  writeFileSync(join(dir, 'e002.json'), JSON.stringify(item));
  const g = sample();
  g.parent_id = 'e030';
  const result = checkAgainstBase({
    text: JSON.stringify(g),
    itemId: g.id,
    existing: join(dir, 'base'),
    specs: dir,
    published: true,
  });
  assert.equal(result.g.parent_id, 'e030');
});
test('the integer finish line accepts equality and rejects one more millimetre', () => {
  const g = sample(),
    r = run(g);
  assert.equal(run(g, { target_mm: r.stats.distance }).stats.distance, r.stats.distance);
  assert.throws(() => run(g, { target_mm: r.stats.distance + 1 }), /travelled/);
});
test('active hinges must achieve measured travel during the run', () => {
  assert.throws(() => run(sample(), { min_swing_mrad: 99999 }), /swing/);
});
test('missing physics limits in a base item abort the check', (t) => {
  const dir = mkdtempSync('.spec-test-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const invalid = structuredClone(item);
  delete invalid.spec.target_mm;
  writeFileSync(join(dir, 'e002.json'), JSON.stringify(invalid));
  assert.throws(() => readItem(dir, 'e002'), /target_mm/);
});
test('a separated pin or submerged spine terminates the run', async () => {
  const physics = await import('../src/physics.js');
  assert.equal(typeof physics.stabilityFailure, 'function');
  const g = sample(),
    b = physics.buildBody(g);
  b[1].x += 0.08;
  assert.match(physics.stabilityFailure(b, g.body.limbs, ground), /pin/);
  const a = physics.buildBody(g);
  a.forEach((b) => (b.y -= 0.4));
  assert.match(physics.stabilityFailure(a, g.body.limbs, ground), /spine/);
});
test('a high-frequency saturated motor pattern still has to cross the line', () => {
  const g = sample();
  for (const l of g.body.limbs) l.max_torque = 6000;
  for (const j of g.controller.joints) {
    j.amp_mrad = 1600;
    j.harm2_amp_mrad = 800;
  }
  g.controller.base_freq_mhz = 4000;
  assert.throws(() => run(g, { max_power: 7, target_mm: 8000 }), /travelled|pin|stop/);
});
