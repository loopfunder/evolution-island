import { withMeasuredNote } from './measured-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
const read = (p) => JSON.parse(readFileSync(new URL('../' + p, import.meta.url)));
test('one reproducible assignment per course slot with preview and effort', async () => {
  assert.ok(existsSync('desk/items/e033.json'), 'generate island assignments');
  const { buildAllItems } = await import('../tools/desk-check/make-items.mjs');
  const items = buildAllItems();
  assert.equal(items.length, 33);
  for (const item of items) {
    assert.deepEqual(read('desk/items/' + item.item_id + '.json'), item);
    assert.ok(item.detail.effort.minutes > 0);
    assert.ok(existsSync(item.detail.preview));
    assert.equal(item.detail.tier, item.spec.tier);
  }
  for (const [tier, points] of [
    ['starter', 1],
    ['standard', 3],
    ['showcase', 6],
  ]) {
    assert.equal(items.slice(3).filter((i) => i.points === points && i.spec.tier === tier).length, 10);
  }
});
test('the legacy list records e001 while its assigned and open starter floors still apply', async () => {
  const { referenceGenome } = await import('./fixtures.mjs');
  const { judge, loadCourse, readItem } = await import('../tools/desk-check/creature.mjs');
  const genome = referenceGenome(0);
  const assigned = readItem('desk/items', 'e001');
  const open = readItem('desk/items', 'e004');
  const course = loadCourse(assigned.spec.course);
  const text = JSON.stringify(genome);
  assert.equal(assigned.spec.target_mm, 6000);
  assert.equal(judge(text, assigned, course).stats.distance, 6718);
  const underOpenId = JSON.stringify({ ...genome, id: open.item_id });
  assert.throws(() => judge(underOpenId, open, course), /travelled 6718 mm, need 8000 mm/);
  assert.throws(() => judge(text, open, course), /id must match e004/);
  const badNote = JSON.stringify({ ...genome, description: 'Four legs sweep across the level sand.' });
  assert.throws(() => judge(badNote, assigned, course), /description needs a measured sentence/);
  assert.deepEqual(read('desk/legacy.json'), ['e001']);
});
test(
  'every open slot has a passing proof against seeds and siblings, including the two field-note corrections',
  { skip: !existsSync('witnesses') && 'requires the private calibration bundle' },
  async (t) => {
    const { buildAllItems } = await import('../tools/desk-check/make-items.mjs');
    const { judge, compare, readItem } = await import('../tools/desk-check/creature.mjs');
    const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
    const notes = readFileSync('witnesses/field-notes.json');
    assert.equal(digest(notes), '4530e54fa6f0fe68dc4b5a9c29873e69ab1e151d54a5b85d92b077c5271f5a41', 'reviewed field-note corrections');
    const corrections = JSON.parse(notes);
    const records = [];
    for (const { item_id: id } of buildAllItems()) {
      const item = readItem('desk/items', id);
      const seed = Number(id.slice(1)) <= 3;
      const path = (seed ? 'creatures/' : 'witnesses/') + id + '.json';
      if (seed && !existsSync(path)) continue;
      const original = readFileSync(path);
      let text = original.toString('utf8');
      const course = read('courses/' + item.spec.course + '.json');
      const correction = corrections[id];
      if (correction) {
        assert.equal(digest(original), correction.original, path);
        assert.throws(() => judge(text, item, course),
          /description needs a measured sentence/);
        const variant = { ...JSON.parse(text), description: correction.description };
        text = JSON.stringify(variant, null, 2) + '\n';
        assert.equal(digest(text), correction.corrected, id + ' corrected bytes');
      }
      if (!seed) text = JSON.stringify(withMeasuredNote(JSON.parse(text), item.spec, course));
      const result = judge(text, item, course);
      if (correction) t.diagnostic(id + ' corrected: ' + result.stats.distance + ' / ' + item.spec.target_mm + ' mm');
      for (const record of records) {
        compare(result, record);
        compare(record, result);
      }
      records.push(result);
      assert.ok(result.stats.distance >= item.spec.target_mm);
    }
    t.diagnostic(records.length + ' passing records, ' + records.length * (records.length - 1) + ' ordered comparisons');
  },
);
test('the browser replay and checker share the engine and the exhibit exposes replay and collection controls', () => {
  assert.ok(existsSync('src/physics.js'), 'shared fixed-step engine');
  const html = readFileSync('index.html', 'utf8');
  for (const label of ['Evolution Island', 'Watch a replay', 'Open slots', 'Field guide'])
    assert.ok(html.includes(label), label);
  for (const file of ['src/main.js', 'tools/desk-check/creature.mjs'])
    assert.match(readFileSync(file, 'utf8'), /physics\.js/);
});
test('the complete format example runs on the shared engine at its stated tier', async () => {
  const { judge, loadCourse } = await import('../tools/desk-check/creature.mjs');
  const doc = readFileSync('docs/FORMAT.md', 'utf8');
  const text = doc.match(/```json\n([\s\S]*?)\n```/)[1],
    g = JSON.parse(text);
  const result = judge(text, read('desk/items/' + g.id + '.json'), loadCourse(g.course));
  assert.equal(result.g.title, 'Tidepool Inchworm');
});
test('thumbnail renderer reproduces a specimen and varies request plates by course and tier', async () => {
  const { plate } = await import('../tools/make-thumbs.mjs');
  const { sample } = await import('./fixtures.mjs');
  const i = read('desk/items/e004.json'),
    c = read('courses/flat-beach.json'),
    g = sample(i.item_id);
  const svg = plate(i, g, c);
  assert.equal(plate(i, g, c), svg);
  assert.doesNotMatch(svg, /<text\b/);
  assert.ok(svg.includes(g.title));
  assert.equal((svg.match(/<g transform="translate/g) ?? []).length, g.body.limbs.length + 1);
  assert.ok(Buffer.byteLength(svg) < 20000);
  const slot = plate(i, null, c);
  assert.notEqual(slot, plate(read('desk/items/e014.json'), null, c));
  assert.notEqual(slot, plate(read('desk/items/e005.json'), null, read('courses/rolling-dunes.json')));
  assert.deepEqual([...slot.matchAll(/<text\b[^>]*>([^<]+)<\/text>/g)].map(m => m[1]), ['Starter']);
  const size = Number(slot.match(/<text\b[^>]*font-size="(\d+)"/)?.[1]);
  for (const width of [94, 160]) assert.ok(size * width / 440 >= 11, 'tier label at ' + width);
});
test('slot drawings keep the complete ghost clear of the stroked terrain and cavern roof', async () => {
  const { plate } = await import('../tools/make-thumbs.mjs');
  const { buildAllItems } = await import('../tools/desk-check/make-items.mjs');
  for (const item of buildAllItems()) {
    const course = read('courses/' + item.spec.course + '.json');
    const svg = plate(item, null, course);
    const terrain = svg.match(/<path id="terrain" d="([^"]+)"[^>]*stroke-width="([\d.]+)"/);
    const ghost = svg.match(/<g id="ghost"[^>]*stroke-width="([\d.]+)"[^>]*>(.*?)<\/g>/);
    assert.ok(terrain && ghost, item.item_id);
    const legs = [...ghost[2].matchAll(/d="M[\d.]+ ([\d.]+)l[-\d.]+ ([\d.]+)"/g)];
    assert.equal(legs.length, item.spec.min_segments - 1);
    const feet = Math.max(...legs.map(m => +m[1] + +m[2])) + ghost[1] / 2;
    const heights = [...terrain[1].matchAll(/[ML][\d.]+ ([-\d.]+)/g)].map(m => +m[1]);
    assert.ok(heights.length > 0);
    assert.ok((Math.min(...heights) - terrain[2] / 2 - feet) * 94 / 440 >= 2, item.item_id);
    assert.equal(terrain[1].split('M').length > 2, course.heights.includes(null));
    const roof = svg.match(/<path id="roof" d="M[\d.]+ ([\d.]+)H[\d.]+"[^>]*stroke-width="([\d.]+)"/);
    assert.equal(Boolean(roof), Boolean(item.spec.ceiling));
    if (roof) assert.ok((+legs[0][1] - ghost[1] / 2 - (+roof[1] + roof[2] / 2)) * 94 / 440 >= 2);
  }
});
test('the publishing job includes the full offline exhibit and excludes private authoring fixtures', () => {
  const main = readFileSync('.github/workflows/main.yml', 'utf8');
  const paths = read('desk/kit.json').pages;
  for (const path of paths) assert.ok(main.includes(path), path);
  assert.doesNotMatch(main, /witnesses|scratch\/|cp -R \. /);
  assert.match(readFileSync('.gitignore', 'utf8'), /^\/witnesses\/$/m);
  assert.match(readFileSync('.github/workflows/desk-check.yml', 'utf8'), /--filter=blob:limit=16385/);
});
test('the local preview serves the public inventory and keeps private witness URLs outside it', async () => {
  const { createPreview } = await import('../tools/serve.mjs');
  const server = createPreview();
  // Drive the actual request handler without binding a network interface.
  const request = (url) =>
    new Promise((resolve) => {
      let status;
      server.emit(
        'request',
        { url, method: 'GET' },
        {
          writeHead(code) {
            status = code;
          },
          end() {
            resolve(status);
          },
        },
      );
    });
  for (const path of ['/', '/src/physics.js', '/creatures/index.json', '/thumbs/slot-e027.svg'])
    assert.equal(await request(path), 200, path);
  for (const path of [
    '/witnesses/e027.json',
    '/scratch/',
    '/creatures/',
    '/desk/items/e027.json',
    '/src/%2e%2e%2fwitnesses%2fe027.json',
  ])
    assert.equal(await request(path), 404, path);
});
