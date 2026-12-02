import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { decodeUtf8, finish, readBoundedFile } from './lib/common.mjs';
import { parseStrictJson } from './lib/strict-json.mjs';
import { buildBody, endpoints, makeRun, surface } from '../../src/physics.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const MAX_BYTES = 16384;
export const validId = (id) => typeof id === 'string' && /^e(?:00[1-9]|0[12][0-9]|03[0-3])$/.test(id);
const fail = (message) => {
  throw new Error(message);
};
const readCreatureBytes = (path) => readBoundedFile(path, MAX_BYTES);
const decodeCreature = (bytes) => {
  const { text, reason } = decodeUtf8(bytes);
  if (reason) fail(reason);
  return text;
};
function parseData(text, depth = 5) {
  if (typeof text !== 'string' || text.length > MAX_BYTES || Buffer.byteLength(text) > MAX_BYTES)
    fail('too large to verify: maximum 16384 UTF-8 bytes');
  return parseStrictJson(text, { maxDepth: depth, maxLength: MAX_BYTES });
}
function fields(obj, keys, label) {
  if (
    !obj ||
    typeof obj !== 'object' ||
    Array.isArray(obj) ||
    Object.keys(obj).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(obj, k))
  )
    fail(label + ' needs exactly ' + keys.join(', '));
}
function integer(value, min, max, label) {
  if (!Number.isSafeInteger(value) || value < min || value > max)
    fail(
      label +
        ' must be an integer from ' +
        min +
        ' to ' +
        max +
        ' (received ' +
        String(typeof value === 'number' ? value : 'non-number') +
        ')',
    );
}
function parameters(obj, ranges, label) {
  fields(obj, Object.keys(ranges), label);
  for (const [k, [lo, hi]] of Object.entries(ranges)) integer(obj[k], lo, hi, label + '.' + k);
}
const common = { length: [40, 260], radius: [8, 40], density: [50, 200] };
const jointRanges = {
  amp_mrad: [0, 1600],
  phase_mrad: [-6283, 6283],
  offset_mrad: [-3142, 3142],
  harm2_amp_mrad: [0, 800],
  harm2_phase_mrad: [-6283, 6283],
  ground_gain: [-500, 500],
};
function pointDistance(x, y, a, b, c, d) {
  const dx = c - a,
    dy = d - b,
    t = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - a - t * dx, y - b - t * dy);
}
export function clearance(first, second) {
  const [a, b, c, d] = endpoints(first),
    [e, f, g, h] = endpoints(second);
  const cross = (x, y, u, v) => x * v - y * u;
  const den = cross(c - a, d - b, g - e, h - f);
  if (den) {
    const t = cross(e - a, f - b, g - e, h - f) / den,
      u = cross(e - a, f - b, c - a, d - b) / den;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return -first.r - second.r;
  }
  return (
    Math.min(
      pointDistance(a, b, e, f, g, h),
      pointDistance(c, d, e, f, g, h),
      pointDistance(e, f, a, b, c, d),
      pointDistance(g, h, a, b, c, d),
    ) -
    first.r -
    second.r
  );
}
export function inspectSpawn(g, course, s) {
  const bodies = buildBody(g),
    mass = bodies.reduce((sum, b) => sum + b.m, 0);
  if (mass > s.max_mass) fail('mass ' + mass.toFixed(3) + ' kg exceeds ' + s.max_mass + ' kg');
  for (const [i, b] of bodies.entries()) {
    const [x, y, u, v] = endpoints(b);
    for (const [cx, cy] of [
      [x, y],
      [u, v],
    ]) {
      const ground = surface(course, cx).height;
      if (
        Math.abs(cx) >= 0.4 ||
        cy <= ground + b.r + 0.005 ||
        cy >= ground + 0.6 ||
        (course.ceiling && cy + b.r >= course.ceiling / 1000)
      )
        fail(
          'segment ' +
            i +
            ' endpoint outside spawn clearance at ' +
            Math.round(cx * 1000) +
            ', ' +
            Math.round(cy * 1000) +
            ' mm',
        );
    }
    for (let j = 0; j < i; j++)
      if (j !== g.body.limbs[i - 1].parent && clearance(b, bodies[j]) < -1e-9)
        fail('spawn overlap between segments ' + i + ' and ' + j);
  }
  return mass;
}
function plain(v, min, max, label) {
  if (
    typeof v !== 'string' ||
    v.length < min ||
    v.length > max ||
    !/^[A-Za-z0-9][A-Za-z0-9 ,.'()-]*$/.test(v) ||
    v !== v.trim()
  )
    fail(label + ' needs ' + min + ' to ' + max + ' plain characters');
}
function schema(g, item) {
  const s = item.spec;
  const keys = ['id', 'course', 'title', 'description', 'body', 'controller'];
  if (Object.hasOwn(g ?? {}, 'parent_id')) keys.push('parent_id');
  fields(g, keys, 'genome');
  if (!validId(item.item_id) || g.id !== item.item_id) fail('id must match ' + item.item_id);
  if (g.course !== s.course) fail('course must be ' + s.course);
  plain(g.title, 3, 48, 'title');
  plain(g.description, 24, 240, 'description');
  if (g.parent_id != null && (!validId(g.parent_id) || g.parent_id === g.id))
    fail('parent_id needs a different accepted creature ID');
  fields(g.body, ['root', 'limbs'], 'body');
  fields(g.controller, ['base_freq_mhz', 'joints'], 'controller');
  parameters(g.body.root, { x: [-399, 399], y: [-100, 599], angle_mrad: [-3142, 3142], ...common }, 'root');
  const limbs = g.body.limbs,
    n = limbs?.length;
  if (!Array.isArray(limbs) || n + 1 < s.min_segments || n + 1 > s.max_limbs)
    fail('use ' + s.min_segments + ' to ' + s.max_limbs + ' total segments, received ' + (n + 1));
  const js = g.controller.joints;
  if (!Array.isArray(js) || js.length !== n) fail('controller needs exactly ' + n + ' joints');
  integer(g.controller.base_freq_mhz, 450, 4000, 'base_freq_mhz');
  let total = 0;
  for (let i = 0; i < n; i++) {
    const l = limbs[i],
      j = js[i];
    parameters(
      l,
      {
        parent: [0, i],
        attach: [0, 1000],
        ...common,
        rest_angle_mrad: [-3142, 3142],
        min_angle_mrad: [-3142, 3142],
        max_angle_mrad: [-3142, 3142],
        max_torque: [100, s.max_joint_torque],
      },
      'limb ' + (i + 1),
    );
    parameters(j, jointRanges, 'controller ' + (i + 1));
    if (
      l.max_angle_mrad - l.min_angle_mrad < 300 ||
      [l.rest_angle_mrad, j.offset_mrad].some((v) => v < l.min_angle_mrad || v > l.max_angle_mrad)
    )
      fail('joint ' + (i + 1) + ' needs at least 300 mrad of travel with rest and offset inside limits');
    total += l.max_torque;
  }
  if (total > s.max_total_torque) fail('total torque ' + total + ' exceeds ' + s.max_total_torque + ' mNm');
  const powered = js.filter((j) => j.amp_mrad >= 300);
  if (powered.length < s.min_active)
    fail(
      'only ' + powered.length + ' active hinges, need ' + s.min_active + ' with amplitude at least 300 mrad',
    );
  checkRhythm(powered, s, 'active hinges');
}

// Only the three original records carry their historical prose. A change to any
// field, including the description, makes a record subject to the active rule.
const originalDigests = new Set([
  '51158db4cdb72c644022e306433df0f308b67ad8fb0a7a136adc8b543971dafa',
  '3a0916e462fcbd6e921a85b6dd73b8d0d1072983ed83e80e081753aab23fdc04',
  '8291d7c21852ba103410315e2571823f540b0cef64d55d7ac1dd6977256069bf',
]);
function historicalRecord(g) {
  if (!['e001', 'e002', 'e003'].includes(g.id)) return false;
  const canonical = JSON.stringify(g, (_, v) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
    return Object.fromEntries(Object.keys(v).sort().map(key => [key, v[key]]));
  });
  return originalDigests.has(createHash('sha256').update(canonical).digest('hex'));
}

// Parse the interval and subject. Comparison with a freshly composed sentence
// also checks the claimed values, units, agreement and the end of the input.
function observation(description, spec, limbs) {
  const contact = /^Through tick (\d+), \d+ limbs? touch(?:es)? the ground\. First limb contact occurs at tick \d+\.$/.exec(description);
  const swing = /^Through tick (\d+), hinge (\d+) swings through \d+ mrad\.$/.exec(description);
  const travel = /^At tick (\d+), the body reaches -?\d+ mm from spawn\. At the finish it reaches -?\d+ mm\.$/.exec(description);
  if (!contact && !swing && !travel) return null;
  const tick = Number((contact ?? swing ?? travel)[1]);
  integer(tick, 1, travel ? spec.ticks - 1 : spec.ticks, 'description tick');
  if (swing) integer(Number(swing[2]), 1, limbs, 'description hinge');
  return { tick, metric: contact ? 'contact' : swing ? 'swing' : 'travel', hinge: swing && Number(swing[2]) };
}
function readObservation(selection, run) {
  if (selection.metric === 'contact') return run.contacts.size;
  if (selection.metric === 'travel') return Math.floor(run.distance);
  const [lo, hi] = run.angles[selection.hinge - 1];
  return Math.round((hi - lo) * 1000);
}
function fieldCaption(selection, value, firstContact, finish) {
  const { tick, metric, hinge } = selection;
  if (metric === 'contact') {
    const limbs = value === 1 ? '1 limb touches' : value + ' limbs touch';
    return 'Through tick ' + tick + ', ' + limbs + ' the ground. First limb contact occurs at tick ' + firstContact + '.';
  }
  if (metric === 'swing') return 'Through tick ' + tick + ', hinge ' + hinge + ' swings through ' + value + ' mrad.';
  return 'At tick ' + tick + ', the body reaches ' + value + ' mm from spawn. At the finish it reaches ' + finish + ' mm.';
}

function checkRhythm(powered, s, label) {
  const phaseDistance = (a, b) => Math.abs(((a - b + 18849 + 3141.5) % 6283) - 3141.5);
  const spread = Math.max(
    ...powered.flatMap((a) => powered.map((b) => phaseDistance(a.phase_mrad, b.phase_mrad))),
  );
  if (spread < 900) fail(label + ' phase separation ' + Math.floor(spread) + ' mrad needs at least 900');
  const harmonics = powered.filter((j) => j.harm2_amp_mrad >= 80).length;
  if (harmonics < s.min_harmonics)
    fail(label + ' has ' + harmonics + ' secondary rhythms, need ' + s.min_harmonics + ' at 80 mrad or higher');
}
// Each field has a small-edit tolerance. Shape fields also have a coarse tolerance.
const rootFields = [
  ['angle_mrad', 130], ['length', 8, 20], ['radius', 3, 20], ['density', 12],
];
const limbFields = [
  ['attach', 50, 200], ['length', 8, 20], ['radius', 3, 20], ['density', 12],
  ['rest_angle_mrad', 130, 500], ['min_angle_mrad', 130], ['max_angle_mrad', 130], ['max_torque', 300],
];
const wrapPhase = (value) => ((value % 6283) + 6283) % 6283;
const driveFields = [
  ['amp_mrad', 120], ['phase_mrad', 160, undefined, true], ['offset_mrad', 130], ['harm2_amp_mrad', 100],
  ['harm2_phase_mrad', 160, undefined, true], ['ground_gain', 80],
];

function signature(g) {
  const controls = [];
  const nodes = [g.body.root, ...g.body.limbs].map((body, i) => {
    const node = { parent: i ? body.parent : -1, children: [], shape: [], fields: [], offset: controls.length };
    function addFields(data, prefix, fields) {
      for (const [name, small, shapeLimit, circular = false] of fields) {
        controls.push(data[name]);
        node.fields.push({ name: prefix + name, small, circular });
        if (shapeLimit !== undefined) node.shape.push([data[name], shapeLimit]);
      }
    }
    if (i === 0) {
      addFields(body, 'body.root.', rootFields);
      addFields(g.controller, 'controller.', [['base_freq_mhz', 120]]);
    } else {
      addFields(body, 'body.limbs[' + (i - 1) + '].', limbFields);
      const j = g.controller.joints[i - 1];
      const canonicalDrive = {
        ...j,
        phase_mrad: j.amp_mrad < 20 ? 0 : wrapPhase(j.phase_mrad),
        harm2_phase_mrad: j.harm2_amp_mrad < 20 ? 0 : wrapPhase(j.harm2_phase_mrad),
      };
      addFields(canonicalDrive, 'controller.joints[' + (i - 1) + '].', driveFields);
    }
    return node;
  });
  for (let i = 1; i < nodes.length; i++) nodes[nodes[i].parent].children.push(i);

  // Sorting is sufficient for exact equality. Approximate matching uses the original parent indices.
  function exactKey(i) {
    const node = nodes[i];
    const values = controls.slice(node.offset, node.offset + node.fields.length);
    return JSON.stringify([values, node.children.map(exactKey).sort()]);
  }
  return { key: exactKey(0), nodes, controls };
}

const capFieldNames = new Set(['min_angle_mrad', 'max_angle_mrad', 'max_torque', 'density']);

function shapeMatches(x, y, allowExtraChildren = false, swapped = false, clockDelta = 0) {
  return x.nodes.map((node, i) => {
    const choices = [];
    const ampIdx = i > 0 ? node.fields.findIndex((f) => f.name.endsWith('.amp_mrad')) : -1;
    const h2AmpIdx = i > 0 ? node.fields.findIndex((f) => f.name.endsWith('.harm2_amp_mrad')) : -1;
    for (const [j, peer] of y.nodes.entries()) {
      if ((i === 0) !== (j === 0)) continue;
      if (allowExtraChildren ? node.children.length > peer.children.length : node.children.length !== peer.children.length)
        continue;
      if (!node.shape.every(([value, limit], k) => Math.abs(value - peer.shape[k][0]) <= limit)) continue;
      const ampActive =
        i > 0 && x.controls[node.offset + ampIdx] >= 20 && y.controls[peer.offset + ampIdx] >= 20;
      const h2Active =
        i > 0 && x.controls[node.offset + h2AmpIdx] >= 20 && y.controls[peer.offset + h2AmpIdx] >= 20;
      const changes = [];
      const coreChanges = [];
      for (const [k, field] of node.fields.entries()) {
        const name = swapped ? peer.fields[k].name : field.name;
        const leaf = name.split('.').at(-1);
        let leftVal = x.controls[node.offset + k];
        const rightVal = y.controls[peer.offset + k];
        if (clockDelta && leaf === 'phase_mrad' && ampActive) leftVal = wrapPhase(leftVal + clockDelta);
        else if (clockDelta && leaf === 'harm2_phase_mrad' && h2Active)
          leftVal = wrapPhase(leftVal + 2 * clockDelta);
        const raw = Math.abs(leftVal - rightVal);
        const delta = field.circular ? Math.min(raw, 6283 - raw) : raw;
        if (delta) {
          const entry = { ...field, name, delta };
          changes.push(entry);
          if (!capFieldNames.has(leaf)) coreChanges.push(entry);
        }
      }
      choices.push({
        j,
        parent: peer.parent,
        changes,
        small: changes.every((c) => c.delta <= c.small),
        coreChanges,
        coreSmall: coreChanges.every((c) => c.delta <= c.small),
      });
    }
    return choices;
  });
}

function candidateClockDeltas(smallSig, largeSig, allowExtraChildren) {
  const deltas = new Set();
  for (let i = 1; i < smallSig.nodes.length; i++) {
    const node = smallSig.nodes[i];
    const ampIdx = node.fields.findIndex((f) => f.name.endsWith('.amp_mrad'));
    const phaseIdx = node.fields.findIndex((f) => f.name.endsWith('.phase_mrad'));
    const h2AmpIdx = node.fields.findIndex((f) => f.name.endsWith('.harm2_amp_mrad'));
    const h2PhaseIdx = node.fields.findIndex((f) => f.name.endsWith('.harm2_phase_mrad'));
    for (let j = 1; j < largeSig.nodes.length; j++) {
      const peer = largeSig.nodes[j];
      if (allowExtraChildren ? node.children.length > peer.children.length : node.children.length !== peer.children.length)
        continue;
      if (!node.shape.every(([value, limit], k) => Math.abs(value - peer.shape[k][0]) <= limit)) continue;
      if (smallSig.controls[node.offset + ampIdx] >= 20 && largeSig.controls[peer.offset + ampIdx] >= 20) {
        const d = wrapPhase(largeSig.controls[peer.offset + phaseIdx] - smallSig.controls[node.offset + phaseIdx]);
        if (d) deltas.add(d);
      }
      if (smallSig.controls[node.offset + h2AmpIdx] >= 20 && largeSig.controls[peer.offset + h2AmpIdx] >= 20) {
        const raw = wrapPhase(largeSig.controls[peer.offset + h2PhaseIdx] - smallSig.controls[node.offset + h2PhaseIdx]);
        const half = Math.round(raw / 2) % 6283;
        if (half) deltas.add(half);
        const opp = (half + 3141) % 6283;
        if (opp) deltas.add(opp);
      }
    }
  }
  return deltas;
}

// At most seven limbs. Parents precede children, so every partial mapping can
// enforce parentage immediately. A peer limb can be used only once.
function findAlignment(nodes, choices, smallOnly, editBudget, coreOnly = false) {
  const matched = [];
  function visit(i, used, remaining) {
    if (i === nodes.length) return true;
    const parent = i === 0 ? -1 : matched[nodes[i].parent].j;
    for (const choice of choices[i]) {
      if (choice.parent !== parent || (used & (1 << choice.j))) continue;
      const list = coreOnly ? choice.coreChanges : choice.changes;
      const isSmall = coreOnly ? choice.coreSmall : choice.small;
      if ((smallOnly && !isSmall) || list.length > remaining) continue;
      matched[i] = choice;
      if (visit(i + 1, used | (1 << choice.j), remaining - list.length)) return true;
    }
    return false;
  }
  return visit(0, 0, editBudget) ? matched : null;
}
export function judge(text, item, terrain) {
  const s = item.spec,
    g = parseData(text);
  if (
    !s ||
    !Number.isInteger(s.ticks) ||
    s.ticks < 600 ||
    s.ticks > 1200 ||
    !Number.isInteger(s.max_limbs) ||
    s.max_limbs > 8 ||
    s.max_limbs < 2
  )
    fail('too large to verify: invalid base simulation budget');
  schema(g, item);
  const course = { ...terrain, ceiling: s.ceiling ?? terrain.ceiling };
  if (
    course.name !== s.course ||
    !Array.isArray(course.heights) ||
    course.heights.length > 128 ||
    course.heights.length < 2
  )
    fail('invalid base course');
  const mass = inspectSpawn(g, course, s);
  const selection = observation(g.description, s, g.body.limbs.length);
  const run = makeRun(g, course, s);
  let value, firstContact;
  while (run.tick < s.ticks && !run.failed) {
    run.step();
    if (firstContact === undefined && run.contacts.size) firstContact = run.tick;
    if (run.tick === selection?.tick) value = readObservation(selection, run);
  }
  if (run.failed) fail(run.failed);
  const moving = g.controller.joints.filter((j, i) => {
    const [lo, hi] = run.angles[i];
    return j.amp_mrad >= 300 && (hi - lo) * 1000 >= (s.min_swing_mrad ?? 200);
  });
  const swings = moving.length;
  if (swings < s.min_active)
    fail(
      'only ' +
        swings +
        ' driven hinges swing through ' +
        (s.min_swing_mrad ?? 200) +
        ' mrad, need ' +
        s.min_active,
    );
  checkRhythm(moving, s, 'measured hinges');
  const distance = Math.floor(run.distance),
    tail = Math.floor(run.tail);
  if (distance < s.target_mm) fail('travelled ' + distance + ' mm, need ' + s.target_mm + ' mm');
  if (s.min_tail_x != null && tail < s.min_tail_x)
    fail('rear clearance ' + tail + ' mm, need ' + s.min_tail_x + ' mm');
  if (s.max_feet && run.contacts.size > s.max_feet)
    fail('biped may use at most ' + s.max_feet + ' contacting limbs, observed ' + run.contacts.size);
  if (run.contacts.size < s.min_feet)
    fail('only ' + run.contacts.size + ' ground-contact limbs, need ' + s.min_feet);
  const advances = run.samples.filter(([x], i, a) => x > (a[i - 1]?.[0] ?? 0)).length;
  if (advances < s.min_advances) fail('only ' + advances + ' advancing half-seconds, need ' + s.min_advances);
  const half = Math.floor(run.samples.length / 2);
  const repeated = run.supportWindows.filter(windows =>
    windows.slice(0, half).includes(true) && windows.slice(half).includes(true)
  ).length;
  if (repeated < s.min_feet) fail(repeated + ' repeated support limbs, need ' + s.min_feet +
    ' with at least 3 contact ticks in one half-second in each half');
  const first = run.samples.slice(0, half).filter(([x], i) => x > (run.samples[i - 1]?.[0] ?? 0)).length;
  const each = Math.ceil(s.min_advances / 4);
  if (Math.min(first, advances - first) < each)
    fail('advancing intervals by half: ' + first + ' and ' + (advances - first) + ', need ' + each + ' in each');
  let caption;
  if (selection) {
    caption = fieldCaption(selection, value, firstContact, distance);
    if (g.description !== caption) fail('description differs from the replay. Measured sentence: ' + caption);
  } else if (!historicalRecord(g)) {
    fail('description needs a measured sentence from docs/FORMAT.md#writing-the-field-note. ' +
      'For example: Through tick T, hinge J swings through V mrad. Choose a tick and a hinge.');
  }
  return {
    g,
    sig: signature(g),
    samples: run.samples,
    stats: {
      ...(caption ? { fieldNote: caption } : {}),
      distance,
      tail,
      advances,
      limbs: g.body.limbs.length + 1,
      energy: +run.energy.toFixed(3),
      mass: +mass.toFixed(3),
      feet: run.contacts.size,
      peakPower: +run.peakPower.toFixed(3),
      course: g.course,
    },
  };
}
export function compare(a, b) {
  const x = a.sig,
    y = b.sig;
  const copy = (why) => fail('too close to creatures/' + b.g.id + '.json: ' + why);
  if (x.key === y.key) copy('same powered tree under relabelling and spawn translation');
  const swapped = x.nodes.length > y.nodes.length;
  const smallSig = swapped ? y : x;
  const largeSig = swapped ? x : y;
  const extraLimbs = largeSig.nodes.length - smallSig.nodes.length;
  const choices = shapeMatches(smallSig, largeSig, extraLimbs > 0, swapped);
  if (choices.some((options) => !options.length)) return;
  const formatDetails = (list) =>
    list.map((c) => c.name + ' delta ' + c.delta + ' (small-edit limit ' + c.small + ')').join(', ');
  const small = findAlignment(smallSig.nodes, choices, true, Infinity, false);
  const aligned = small ?? findAlignment(smallSig.nodes, choices, false, 2, false);
  if (aligned) {
    const changes = aligned.flatMap((pair) => pair.changes);
    const details = formatDetails(changes);
    if (extraLimbs > 0) {
      copy(
        'embedded copy with ' +
          extraLimbs +
          ' extra segment(s) and ' +
          changes.length +
          ' changed parameters on shared segments' +
          (details ? ': ' + details : ''),
      );
    }
    if (small) copy('small-edit tolerances cover ' + changes.length + ' changed parameters: ' + details);
    copy('at most two altered parameters on a closely matching body: ' + changes.length + ' changed: ' + details);
  }
  const coreSmall = findAlignment(smallSig.nodes, choices, true, Infinity, true);
  const coreAligned = coreSmall ?? findAlignment(smallSig.nodes, choices, false, 2, true);
  if (coreAligned) {
    const coreChanges = coreAligned.flatMap((pair) => pair.coreChanges);
    const details = formatDetails(coreChanges);
    copy(
      (extraLimbs > 0 ? 'embedded copy with ' + extraLimbs + ' extra segment(s) and ' : 'core body and drive match with ') +
        coreChanges.length +
        ' non-limit parameter changes' +
        (details ? ': ' + details : ' (limit/torque/density edits alone do not make a distinct creature)'),
    );
  }
  for (const clockDelta of candidateClockDeltas(smallSig, largeSig, extraLimbs > 0)) {
    const shifted = shapeMatches(smallSig, largeSig, extraLimbs > 0, swapped, clockDelta);
    if (shifted.some((options) => !options.length)) continue;
    const shiftSmall = findAlignment(smallSig.nodes, shifted, true, Infinity, false);
    const shiftAligned = shiftSmall ?? findAlignment(smallSig.nodes, shifted, false, 2, false);
    const shiftCore =
      shiftAligned ??
      findAlignment(smallSig.nodes, shifted, true, Infinity, true) ??
      findAlignment(smallSig.nodes, shifted, false, 2, true);
    if (shiftCore) {
      const list = shiftAligned
        ? shiftAligned.flatMap((pair) => pair.changes)
        : shiftCore.flatMap((pair) => pair.coreChanges);
      const details = formatDetails(list);
      const signed = clockDelta > 3141 ? clockDelta - 6283 : clockDelta;
      copy(
        'global clock phase shift (' +
          signed +
          ' mrad) with ' +
          (extraLimbs > 0 ? extraLimbs + ' extra segment(s) and ' : '') +
          list.length +
          ' remaining changed parameters' +
          (details ? ': ' + details : ''),
      );
    }
  }
  if (a.g.course !== b.g.course || !findAlignment(smallSig.nodes, choices, false, Infinity, false)) return;
  const count = Math.min(a.samples.length, b.samples.length);
  let peak = 0, sample = 0, axis = 0;
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 2; k++) {
      const delta = Math.abs(a.samples[i][k] - b.samples[i][k]);
      if (delta > 100) return;
      if (delta > peak) { peak = delta; sample = i; axis = k; }
    }
  }
  copy('similar body and path within 100 mm: maximum ' + peak + ' mm at sample ' +
    (sample + 1) + ' on ' + ['x', 'y'][axis] + ' across ' + count + ' shared samples');
}
export function readItem(dir, id) {
  if (!validId(id)) fail('invalid creature slot');
  const item = parseData(decodeCreature(readCreatureBytes(join(dir, id + '.json'))));
  if (item.item_id !== id || item.slot_path !== 'creatures/' + id + '.json')
    fail('item_id and slot_path must match the item file name');
  const s = item.spec;
  if (!s || !['starter', 'standard', 'showcase'].includes(s.tier)) fail('invalid base item tier');
  const bounds = {
    ticks: [600, 1200],
    target_mm: [0, 100000],
    min_segments: [2, 8],
    max_limbs: [2, 8],
    max_mass: [1, 100],
    max_joint_torque: [100, 12000],
    max_total_torque: [100, 96000],
    max_power: [1, 1000],
    min_active: [1, 7],
    min_harmonics: [0, 7],
    min_feet: [1, 7],
    min_advances: [1, 40],
    min_swing_mrad: [1, 6200],
    ceiling: [0, 1000],
  };
  for (const [key, [lo, hi]] of Object.entries(bounds)) integer(s[key], lo, hi, 'base ' + key);
  if (s.min_tail_x !== null) integer(s.min_tail_x, -400, 100000, 'base min_tail_x');
  if (s.max_feet !== null) integer(s.max_feet, 1, 7, 'base max_feet');
  return item;
}
export function loadCourse(name) {
  if (!/^[a-z]+(?:-[a-z]+)*$/.test(name)) fail('invalid course name');
  return parseData(decodeCreature(readCreatureBytes(join(ROOT, 'courses', name + '.json'))));
}
export function checkAgainstBase({ text, itemId, existing, specs, skipId, published = false }) {
  if (!statSync(existing).isDirectory()) fail('base catalogue missing');
  const item = readItem(specs, itemId),
    result = judge(text, item, loadCourse(item.spec.course));
  if (!published && result.g.parent_id && !existsSync(join(existing, result.g.parent_id + '.json')))
    fail('parent_id must name an existing merged creature');
  for (let n = 1; n <= 33; n++) {
    const id = 'e' + String(n).padStart(3, '0'),
      file = join(existing, id + '.json');
    if (id === skipId || !existsSync(file)) continue;
    const other = readItem(specs, id);
    compare(result, judge(decodeCreature(readCreatureBytes(file)), other, loadCourse(other.spec.course)));
  }
  return result;
}
export const statsSummary = (id, s) =>
  id +
  ' (course=' +
  s.course +
  ', limbs=' +
  s.limbs +
  ', distance=' +
  (s.distance / 1000).toFixed(3) +
  'm, energy=' +
  s.energy +
  'J)';
function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(
      ['gate', 'out', 'id', 'existing', 'specs'].map((name) => [name, { type: 'string' }]),
    ),
  });
  const out = values.out ? resolve(values.out) : null;
  let itemId;
  try {
    let file;
    let metadata;
    let skipId;
    if (values.gate) {
      if (!out || positionals.length || values.id)
        fail('use --gate and --out without a positional file or --id');
      metadata = parseData(decodeCreature(readCreatureBytes(values.gate)), 4);
      itemId = metadata?.item_id;
      if (!validId(itemId) || metadata.path !== `creatures/${itemId}.json`)
        fail('gate.json needs a valid matching item id and slot path');
      if (metadata.kind === 'remove') {
        // The gate verified desk identity and the deletion. No contribution is read.
        return finish(out, {
          stage: 'creature',
          kind: 'remove',
          accepted: true,
          item_id: itemId,
          summary: `removal of creatures/${itemId}.json by the desk`,
        });
      }
      if (metadata.kind !== 'add') fail('gate.json has an unknown kind');
      if (metadata.file !== 'submission.json') fail('gate.json must name the fixed submission.json file');
      if (!values.existing || !values.specs) fail('CI needs --existing and --specs from the base checkout');
      file = join(dirname(values.gate), 'submission.json');
    } else {
      if (positionals.length !== 1) {
        console.log(
          'usage: node tools/desk-check/creature.mjs <creature.json> [--id e004] [--existing creatures] [--specs desk/items]',
        );
        return 2;
      }
      [file] = positionals;
      itemId = values.id ?? basename(file, '.json');
      if (!validId(itemId) || basename(file) !== itemId + '.json')
        fail('the file name must be the slot ID followed by .json');
    }

    const existing = resolve(values.existing ?? join(ROOT, 'creatures'));
    if (!metadata && validId(itemId) && resolve(file) === join(existing, `${itemId}.json`)) skipId = itemId;
    const bytes = readCreatureBytes(file);
    if (
      metadata &&
      (metadata.bytes !== bytes.length ||
        metadata.sha256 !== createHash('sha256').update(bytes).digest('hex'))
    ) {
      fail('submission.json does not match the size and digest recorded by the gate');
    }
    const { stats } = checkAgainstBase({
      text: decodeCreature(bytes),
      itemId,
      existing,
      skipId,
      specs: resolve(values.specs ?? join(ROOT, 'desk', 'items')),
    });
    return finish(out, {
      stage: 'creature',
      accepted: true,
      item_id: itemId,
      summary: statsSummary(itemId, stats),
    });
  } catch (error) {
    return finish(out, {
      stage: 'creature',
      accepted: false,
      reason: error.code === 'ENOENT' ? 'the gate or creature file was not found' : error.message,
    });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
