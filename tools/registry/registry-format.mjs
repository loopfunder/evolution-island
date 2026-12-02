import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { credit, addedCredit } from './history.mjs';
import { loadProject } from '../desk-check/lib/common.mjs';
import { readItem, judge, loadCourse } from '../desk-check/creature.mjs';
import { makeThumbs } from '../make-thumbs.mjs';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export { handleFrom, parseLog } from './history.mjs';
export const authorFrom = (record) =>
  credit(record, loadProject(join(ROOT, 'desk/project.json')).desk_bot_id);
export const addedBy = (file, cwd = ROOT) => addedCredit('creatures/' + file, cwd);
export function main() {
  const local = process.argv.includes('--local'),
    creatures = [],
    slots = [],
    courses = {};
  for (let n = 1; n <= 33; n++) {
    const id = 'e' + String(n).padStart(3, '0'),
      item = readItem(join(ROOT, 'desk/items'), id),
      file = join(ROOT, item.slot_path);
    const { spec } = item;
    courses[spec.course] ??= loadCourse(spec.course);
    if (existsSync(file)) {
      const { g, stats, samples } = judge(readFileSync(file, 'utf8'), item, courses[spec.course]);
      const author = (!local && authorFrom(addedBy(id + '.json'))) || (n <= 3 ? 'Loopfunder' : 'unknown');
      creatures.push({ genome: g, stats, samples, author, spec, preview: 'thumbs/' + id + '.svg' });
    } else if (n > 3) slots.push(item);
  }
  const data = JSON.stringify({ version: 1, creatures, slots, courses }, null, 2) + '\n',
    file = join(ROOT, 'creatures/index.json');
  if (process.argv.includes('--check')) {
    if (readFileSync(file, 'utf8') !== data) throw Error('creatures/index.json needs regeneration');
    return;
  }
  makeThumbs();
  writeFileSync(file, data);
  console.log('Indexed ' + creatures.length + ' specimens and ' + slots.length + ' open course slots.');
}
