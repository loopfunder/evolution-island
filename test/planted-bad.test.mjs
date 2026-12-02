import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { withMeasuredNote } from './measured-fixture.mjs';
import { checkAgainstBase, loadCourse, readItem } from '../tools/desk-check/creature.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const BANK_DIR = join(ROOT, 'test', 'planted-bad');

const EXPECTED_REASONS = {
  '01-spar-shift-0518mm-e005.json': /too close to creatures\/e002\.json: small-edit tolerances cover 1 changed parameters: body\.limbs\[0\]\.attach delta 2/,
  '02-phase-wrap-2pi-e004.json': /too close to creatures\/e002\.json: same powered tree under relabelling and spawn translation/,
  '03-phase-wrap-small-nudge-e004.json': /too close to creatures\/e002\.json: small-edit tolerances cover 3 changed parameters: .*phase_mrad delta 40/,
  '04-reordered-limbs-copy-e005.json': /too close to creatures\/e002\.json: same powered tree under relabelling and spawn translation/,
  '05-two-param-edit-copy-e005.json': /too close to creatures\/e002\.json: at most two altered parameters on a closely matching body: 2 changed/,
  '06-phase-locked-gait-e005.json': /phase separation 0 mrad needs at least 900/,
  '07-no-harmonics-e005.json': /has 0 secondary rhythms, need 1 at 80 mrad or higher/,
  '08-inactive-hinges-e005.json': /only 1 active hinges, need 2 with amplitude at least 300 mrad/,
  '09-generic-description-e005.json': /description needs a measured sentence/,
  '10-impossible-leg-count-e005.json': /description needs a measured sentence/,
  '11-spawn-overlap-e005.json': /spawn overlap between segments/,
  '12-underground-spawn-e005.json': /outside spawn clearance/,
  '13-missing-parent-e005.json': /parent_id must name an existing merged creature/,
  '14-wrong-course-e004.json': /course must be flat-beach/,
  '15-oversized-e005.json': /too large to verify \(max 16384 bytes\)/,
  '16-extra-field-e005.json': /genome needs exactly id, course, title, description, body, controller/,
  '17-dead-antenna-same-course-e005.json': /too close to creatures\/e002\.json: embedded copy with 1 extra segment\(s\)/,
  '18-dead-antenna-standard-e016.json': /too close to creatures\/e003\.json: embedded copy with 1 extra segment\(s\)/,
  '19-slack-limits-cross-course-e014.json': /too close to creatures\/e003\.json: core body and drive match with 0 non-limit parameter changes/,
  '20-drop-spawn-slack-limits-e005.json': /too close to creatures\/e002\.json: core body and drive match with 0 non-limit parameter changes/,
  '21-clock-shift-same-course-e005.json': /too close to creatures\/e002\.json: global clock phase shift/,
  '22-clock-shift-standard-e014.json': /too close to creatures\/e003\.json: global clock phase shift/,
  '23-clock-shift-same-course-e006.json': /too close to creatures\/e003\.json: global clock phase shift/,
};

function inferSlotId(name, bytes) {
  const fromName = name.match(/\b(e(?:00[4-9]|0[12][0-9]|03[0-3]))\b/);
  if (fromName) return fromName[1];
  try {
    const parsed = JSON.parse(bytes.toString('utf8'));
    if (typeof parsed?.id === 'string' && /^e(?:00[4-9]|0[12][0-9]|03[0-3])$/.test(parsed.id)) {
      return parsed.id;
    }
  } catch {
    // Non-JSON or malformed fixtures still run against an open starter slot.
  }
  return 'e005';
}

test('planted-bad bank has at least 12 fixtures and every fixture is rejected by the creature CLI', (t) => {
  const files = readdirSync(BANK_DIR).filter((name) => !name.startsWith('.')).sort();
  assert.ok(files.length >= 12, `expected at least 12 planted-bad fixtures, found ${files.length}`);
  const tmp = mkdtempSync(join(ROOT, 'scratch-planted-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));

  for (const name of files) {
    const bytes = readFileSync(join(BANK_DIR, name));
    const slotId = inferSlotId(name, bytes);
    const staged = join(tmp, `${slotId}.json`);
    writeFileSync(staged, bytes);
    const check = () => spawnSync(
      process.execPath,
      ['tools/desk-check/creature.mjs', staged, '--existing', 'creatures', '--specs', 'desk/items'],
      { cwd: ROOT, encoding: 'utf8' },
    );
    let res = check();
    assert.equal(res.status, 1, `planted-bad fixture ${name} was not rejected:\n${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /^REJECTED:/, `missing REJECTED prefix for ${name}: ${res.stdout}`);
    // Preserve the raw rejection. Give old movement and lineage controls a
    // measured note as well so the original diagnostic is still exercised.
    if (/description needs a measured sentence/.test(res.stdout) && !/^(09|10)-/.test(name)) {
      const g = JSON.parse(bytes), { spec } = readItem(join(ROOT, 'desk/items'), slotId);
      writeFileSync(staged, JSON.stringify(withMeasuredNote(g, spec, loadCourse(spec.course))));
      res = check();
      assert.equal(res.status, 1, name);
    }
    if (Object.hasOwn(EXPECTED_REASONS, name)) {
      assert.match(res.stdout, EXPECTED_REASONS[name], `unexpected reason for ${name}: ${res.stdout}`);
    }
    rmSync(staged, { force: true });
  }
});

function measuredInput(g) {
  const { spec } = readItem(join(ROOT, 'desk/items'), g.id);
  return JSON.stringify(withMeasuredNote(g, spec, loadCourse(spec.course)));
}

test('dead harmonic phase edits cannot disguise a copy when harm2_amp_mrad is zero', () => {
  const e2 = JSON.parse(readFileSync(join(ROOT, 'creatures/e002.json'), 'utf8'));
  const cand = structuredClone(e2);
  cand.id = 'e004';
  cand.course = 'flat-beach';
  // Zero out harm2_amp on joint 0 and change its harm2_phase + two 2pi wraps on joints 1 and 2.
  cand.controller.joints[0].harm2_amp_mrad = 0;
  cand.controller.joints[0].harm2_phase_mrad = 1234;
  cand.controller.joints[1].harm2_phase_mrad += 6283;
  cand.controller.joints[2].phase_mrad -= 6283;
  assert.throws(
    () => checkAgainstBase({ text: measuredInput(cand), itemId: 'e004', existing: join(ROOT, 'creatures'), specs: join(ROOT, 'desk/items') }),
    /too close to creatures\/e002\.json/,
  );
});

test('multi-limb density tweaks alone cannot disguise a copy across courses', () => {
  const e3 = JSON.parse(readFileSync(join(ROOT, 'creatures/e003.json'), 'utf8'));
  const cand = structuredClone(e3);
  cand.id = 'e014';
  cand.course = 'flat-beach';
  for (let i = 0; i < 3; i++) cand.body.limbs[i].density += 13;
  assert.throws(
    () => checkAgainstBase({ text: measuredInput(cand), itemId: 'e014', existing: join(ROOT, 'creatures'), specs: join(ROOT, 'desk/items') }),
    /too close to creatures\/e003\.json: core body and drive match with 0 non-limit parameter changes/,
  );
});

test('public copy stays factual and avoids prohibited wording', () => {
  const words = JSON.parse(readFileSync(join(ROOT, 'desk/words.json'), 'utf8'));
  assert.ok(words.summary.length <= 240, `desk/words.json summary is ${words.summary.length} chars (max 240)`);
  const copyFiles = [
    'index.html',
    'desk/words.json',
    'README.md',
    'docs/FORMAT.md',
    'docs/QUALITY.md',
  ];
  const forbidden = /\b(token|tokens|sokoban|openai|anthropic|claude|gpt|gemini|prize|prizes|money|paid|reward|rewards)\b/i;
  for (const rel of copyFiles) {
    const text = readFileSync(join(ROOT, rel), 'utf8');
    assert.doesNotMatch(text, forbidden, `prohibited copy in ${rel}`);
    const withoutDoctype = text.replace(/<!doctype html>/i, '');
    assert.doesNotMatch(withoutDoctype, /!/, `exclamation mark in ${rel}`);
  }
});
