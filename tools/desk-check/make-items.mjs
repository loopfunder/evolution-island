import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
export const habitats = [
  [
    'flat-beach',
    'Flat Beach',
    'a level strand of packed sand',
    'Use the even footing to turn a repeated stroke into a long glide.',
  ],
  [
    'rolling-dunes',
    'Rolling Dunes',
    'rounded ridges of loose sand',
    'Time the recovery stroke for the far side of each dune.',
  ],
  [
    'stone-steps',
    'Stone Steps',
    'bevelled shelves rising 80 mm at a time',
    'Get the rear feet onto the shelf after the leading foot climbs.',
  ],
  [
    'driftwood-logs',
    'Driftwood Logs',
    'low ridges with a steep lee face',
    'Keep ground contact as the body tips over the crest.',
  ],
  [
    'tidal-gaps',
    'Tidal Gaps',
    'channels interrupting the tidal flats',
    'Leave enough reach for the leading foot to find the next bank.',
  ],
  [
    'low-cavern',
    'Low Cavern',
    'a low roof above a rippled floor',
    'Fold the recovery stroke underneath the spine to conserve headroom.',
  ],
  [
    'steep-ridge',
    'Steep Ridge',
    'an ascending sequence of ridgelines',
    'Share the load between the front and rear feet on the ascent.',
  ],
  [
    'crater-basins',
    'Crater Basins',
    'a chain of shallow concave hollows',
    'Carry momentum through each hollow and up its opposite lip.',
  ],
  [
    'broken-causeway',
    'Broken Causeway',
    'raised slabs separated by missing spans',
    'Keep the rear of the body clear of the last broken edge.',
  ],
  [
    'summit-gauntlet',
    'Summit Gauntlet',
    'a rising sequence of ledges, hollows and ramps',
    'Keep a regular stride as the pitch changes along the route.',
  ],
];
const tiers = ['starter', 'standard', 'showcase'];
// Measured fixed lines in mm. Each open slot has a separate passing design.
const lines = [
  [8000, 8500, 6000, 6500, 6000, 7000, 5500, 6500, 7000, 8000],
  [13500, 13000, 10000, 10500, 10000, 11500, 9000, 10500, 11500, 13000],
  [16000, 19500, 18000, 14500, 15000, 14500, 15500, 13000, 16500, 19000],
];
const seedLines = [6000, 8500, 7000];
export function buildAllItems() {
  return Array.from({ length: 33 }, (_, i) => {
    const number = i + 1,
      seed = number <= 3,
      t = seed ? i : Math.floor((i - 3) / 10),
      slot = seed ? i : (i - 3) % 10;
    const c = !seed && t === 2 ? [0, 0, 1, 2, 3, 4, 5, 6, 8, 9][slot] : slot;
    const [course, name, terrain, tip] = habitats[c],
      tier = tiers[t],
      id = 'e' + String(number).padStart(3, '0');
    const target = seed ? seedLines[i] : lines[t][slot],
      meters = (target / 1000).toFixed(2);
    const n = number === 24 ? 3 : !seed && t === 2 ? 4 : 3 + t,
      ticks = !seed && t > 0 ? 1200 : [600, 720, 900, 900, 900, 900, 900, 900, 1080, 1200][c];
    const spec = {
      tier,
      course,
      ticks,
      target_mm: target,
      min_segments: n,
      max_limbs: number === 24 ? 4 : [6, 6, 7, 7, 6, 6, 7, 7, 8, 8][c],
      max_mass: 12,
      max_joint_torque: 6000,
      max_total_torque: [18000, 21000, 24000][t],
      max_power: [45, 36, 30][t],
      min_active: n - 1,
      min_swing_mrad: [200, 300, 400][t],
      min_harmonics: number === 24 ? 2 : [1, 2, 3][t],
      min_feet: number === 24 ? 2 : [2, 2, 3][t],
      max_feet: number === 24 ? 2 : null,
      min_advances: number === 24 ? 22 : !seed && t === 2 ? 20 : [4, 6, 8][t],
      ceiling: c === 5 ? [280, 240, 210][t] : 0,
      min_tail_x: [4, 8].includes(c) ? Math.max(0, target - 250) : null,
    };
    const title =
      name +
      ' · ' +
      (number === 24 ? 'Biped' : number === 25 ? 'Endurance' : ['Survey', 'Traverse', 'Expedition'][t]);
    const needs = [
      n +
        '–' +
        spec.max_limbs +
        ' segments, ' +
        (n - 1) +
        ' active hinges swinging ' +
        spec.min_swing_mrad +
        ' mrad and ' +
        spec.min_harmonics +
        ' secondary rhythm' +
        (spec.min_harmonics === 1 ? '' : 's') +
        '.',
      'Reach ' +
        meters +
        ' m in ' +
        ticks / 60 +
        ' s on ' +
        name +
        ' with ' +
        spec.min_advances +
        ' advancing half-seconds.',
      'Use ' + spec.min_feet + ' ground-contact limbs within ' + spec.max_power + ' W.',
    ];
    if (spec.max_feet) needs.push('Exactly two limbs may make ground contact.');
    if (spec.ceiling) needs.push('Fit beneath a ' + spec.ceiling + ' mm ceiling.');
    if (spec.min_tail_x !== null) needs.push('Carry the back edge beyond ' + spec.min_tail_x + ' mm.');
    const detail = {
      summary: 'Build a ' + tier + ' creature for ' + terrain + ' and take it ' + meters + ' m. ' + tip,
      tier,
      effort: {
        minutes: [12, 28, 55][t],
        model: ['light', 'standard', 'heavy'][t],
        why: [
          'Tune two staggered strokes with a small local parameter sweep.',
          'Balance at least three active joints and repeat the course while trimming power.',
          'Coordinate a richer body in a constrained power budget and compare several families of gaits.',
        ][t],
      },
      preview: 'thumbs/slot-' + id + '.svg',
      needs,
    };
    return {
      item_id: id,
      title,
      brief:
        detail.summary +
        ' ' +
        needs.join(' ') +
        ' Run node tools/desk-check/local.mjs creatures/' +
        id +
        '.json.',
      acceptance:
        'One original UTF-8 genome at creatures/' +
        id +
        '.json within 16384 bytes. ' +
        needs.join(' ') +
        ' Pass the spawn, control, originality and stability rules in docs/FORMAT.md.',
      check_kind: 'auto',
      slot_path: 'creatures/' + id + '.json',
      depends_on: [],
      points: [1, 3, 6][t],
      spec,
      detail,
    };
  });
}
if (import.meta.main) {
  const dir = fileURLToPath(new URL('../../desk/items/', import.meta.url));
  mkdirSync(dir, { recursive: true });
  for (const item of buildAllItems())
    writeFileSync(dir + item.item_id + '.json', JSON.stringify(item, null, 2) + '\n');
}
