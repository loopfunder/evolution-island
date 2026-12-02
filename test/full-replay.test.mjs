import { withMeasuredNote } from './measured-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { referenceGenome } from './fixtures.mjs';
import { judge, loadCourse, readItem } from '../tools/desk-check/creature.mjs';
import { referenceReplay } from './reference-replay.mjs';

const sand = existsSync('witnesses')
  ? JSON.parse(readFileSync('witnesses/brief-example.json', 'utf8'))
  : referenceGenome(0);

test('300 generated tier-sized bodies agree with an independent full-course judge', (t) => {
  const counts = { starter: [0, 0], standard: [0, 0], showcase: [0, 0] };
  const schedules = [
    ['e004', sand],
    ['e005', referenceGenome(1)],
    ['e006', referenceGenome(2)],
    ['e015', referenceGenome(1)],
    ['e016', referenceGenome(2)],
    ['e027', referenceGenome(2)],
    ['e018', referenceGenome(1)],
    ['e019', referenceGenome(2)],
    ['e029', referenceGenome(2)],
    ['e030', referenceGenome(2)],
    ['e032', referenceGenome(2)],
    ['e001', referenceGenome(0)],
    ['e002', referenceGenome(1)],
    ['e003', referenceGenome(2)],
  ];
  for (let i = 0; i < 300; i++) {
    const [id, base] = schedules[i % schedules.length];
    const item = readItem('desk/items', id), s = item.spec, c = loadCourse(s.course);
    const g = structuredClone(base);
    g.id = id;
    g.course = s.course;
    const n = Math.floor(i / schedules.length);
    g.controller.base_freq_mhz += (n % 7) * 11;
    g.controller.joints[0].offset_mrad += Math.floor(n / 7) * 17;
    const independent = referenceReplay(g, c, s);
    let result, rejection;
    try {
      result = judge(JSON.stringify(withMeasuredNote(g, s, c)), item, c);
    } catch (error) {
      rejection = error.message;
    }
    assert.equal(Boolean(result), independent.accepted, JSON.stringify({ i, id, rejection, independent }));
    counts[s.tier][Number(independent.accepted)]++;
    if (result) {
      assert.equal(independent.ticks, s.ticks);
      for (const metric of ['distance', 'tail', 'advances', 'feet']) {
        assert.equal(result.stats[metric], independent[metric], id + ' ' + i + ' ' + metric);
      }
      assert.deepEqual(result.samples, independent.samples);
    }
  }
  for (const [tier, [rejected, accepted]] of Object.entries(counts)) {
    t.diagnostic(tier + ' accepted ' + accepted + ', rejected ' + rejected);
    assert.ok(accepted && rejected, tier);
  }
});
