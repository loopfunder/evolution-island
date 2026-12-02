import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildBody, surface } from '../src/physics.js';
import { readItem } from './desk-check/creature.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const ink = '#283b30';
const palettes = [
  ['#dfe9d2', '#608360', '#a5bb80'],
  ['#f4e3c2', '#a76139', '#d69557'],
  ['#dbe6e1', '#467578', '#9ab4a2'],
];
const fmt = (v) => Number(v.toFixed(2));
const mix = (a, b, t) =>
  '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
const esc = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
export function plate(item, genome, course) {
  const t = ['starter', 'standard', 'showcase'].indexOf(item.spec.tier),
    [paper, shade, light] = palettes[t],
    id = item.item_id;
  const tier = item.spec.tier[0].toUpperCase() + item.spec.tier.slice(1);
  const description = genome
    ? `${id.toUpperCase()} · Lateral view at spawn`
    : `${id.toUpperCase()} · ${tier} · ${item.spec.target_mm / 1000} m goal. Suggested body above the course profile.`;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 440 208" role="img"><title>${esc(genome?.title ?? item.title)}</title><desc>${esc(description)}</desc><defs><pattern id="grid" width="18" height="18" patternUnits="userSpaceOnUse"><path d="M18 0H0V18" fill="none" stroke="${ink}" opacity=".08"/></pattern><pattern id="h" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(22)"><path d="M0 0V5" stroke="${ink}" opacity=".26"/></pattern></defs><rect width="440" height="208" fill="${paper}"/><rect width="440" height="208" fill="url(#grid)"/>`,
  ];
  const corner = (x, y, sx, sy) =>
    `<path d="M${x + sx * 8} ${y}H${x}v${sy * 8}" fill="none" stroke="${ink}" opacity=".44"/>`;
  parts.push(corner(13, 13, 1, 1), corner(427, 13, -1, 1), corner(13, 195, 1, -1), corner(427, 195, -1, -1));
  if (genome) {
    const body = buildBody(genome);
    const minX = Math.min(...body.map((b) => b.x - Math.abs(b.rx) - b.r)),
      maxX = Math.max(...body.map((b) => b.x + Math.abs(b.rx) + b.r));
    const minY = Math.min(...body.map((b) => b.y - Math.abs(b.ry) - b.r)),
      maxY = Math.max(...body.map((b) => b.y + Math.abs(b.ry) + b.r));
    const scale = Math.min(322 / (maxX - minX), 127 / (maxY - minY)),
      cx = (minX + maxX) / 2,
      cy = (minY + maxY) / 2;
    // Lit-cylinder segments, metal hinge pins and a soft contact shadow; geometry is unchanged.
    const lit = (id, y1, y2) =>
      `<linearGradient id="${id}" x1="0" y1="${y1}" x2="0" y2="${y2}"><stop offset="0" stop-color="${mix(shade, '#fff6dc', 0.45)}"/><stop offset=".3" stop-color="${shade}"/><stop offset=".62" stop-color="${shade}"/><stop offset="1" stop-color="${mix(shade, ink, 0.45)}"/></linearGradient>`;
    parts.push(
      `<defs>${lit('lit', 0, 1)}${lit('litf', 1, 0)}<radialGradient id="pin" cx=".36" cy=".32" r=".78"><stop offset="0" stop-color="#fffbe9"/><stop offset=".5" stop-color="${paper}"/><stop offset="1" stop-color="${mix(paper, ink, 0.35)}"/></radialGradient><radialGradient id="shadow"><stop offset="0" stop-color="${ink}" stop-opacity=".26"/><stop offset=".6" stop-color="${ink}" stop-opacity=".12"/><stop offset="1" stop-color="${ink}" stop-opacity="0"/></radialGradient></defs>`,
      `<ellipse cx="220" cy="${fmt(108 + ((maxY - minY) * scale) / 2 + 7)}" rx="${fmt((maxX - minX) * scale * 0.52)}" ry="7" fill="url(#shadow)"/>`,
    );
    for (const b of [...body].reverse()) {
      const x = fmt(220 + (b.x - b.rx - cx) * scale),
        y = fmt(103 - (b.y - b.ry - cy) * scale),
        l = fmt(b.l * scale),
        r = fmt(b.r * scale),
        turn = (-b.a * 180) / Math.PI;
      const grad = Math.cos((turn * Math.PI) / 180) >= 0 ? 'lit' : 'litf',
        streak = fmt(-r * (grad === 'lit' ? 0.48 : -0.48));
      parts.push(
        `<g transform="translate(${x} ${y}) rotate(${fmt(turn)})"><rect x="${-r}" y="${-r}" width="${l + 2 * r}" height="${2 * r}" rx="${r}" fill="url(#${grad})" stroke="${ink}" stroke-width="1.8"/><path d="M${fmt(r * 0.2)} ${streak}H${fmt(l - r * 0.2)}" stroke="#fff" stroke-width="${fmt(Math.max(1, r * 0.28))}" stroke-linecap="round" opacity=".42"/><path d="M${r} 0H${l - r}" stroke="${ink}" stroke-dasharray="5 3" opacity=".3"/>`,
      );
      for (const h of [0, l])
        parts.push(
          `<circle cx="${h}" r="${r * 0.66}" fill="url(#pin)" stroke="${ink}" stroke-width="1.5"/><circle cx="${h}" r="${r * 0.25}" fill="${ink}"/>`,
        );
      parts.push('</g>');
    }
  } else {
    const span = course.spacing * (course.heights.length - 1) * 1.65;
    const heights = Array.from({ length: 101 }, (_, i) => surface(course, ((i / 100) * span) / 1000).height);
    const ground = heights.filter(height => height >= -2);
    const low = Math.min(...ground), high = Math.max(...ground);
    // Fit each relief into the terrain band, retaining breaks over open pits.
    const scaleY = high === low ? 0 : Math.min(800, 36 / (high - low));
    const y = height => 186 - (height - low) * scaleY;
    let path = '', pen = false;
    heights.forEach((height, i) => {
      if (height < -2) {
        pen = false;
        return;
      }
      path += (pen ? 'L' : 'M') + fmt(28 + i * 3.84) + ' ' + fmt(y(height));
      pen = true;
    });
    parts.push(
      `<text x="25" y="59" font-family="sans-serif" font-size="52" font-weight="700" fill="${ink}">${tier}</text>`,
    );
    if (item.spec.ceiling)
      parts.push(`<path id="roof" d="M28 78H412" stroke="${shade}" stroke-width="5" stroke-dasharray="16 7"/>`);
    parts.push(`<path id="terrain" d="${path}" stroke="${shade}" stroke-width="7" stroke-linejoin="round" fill="none"/>`);
    const legs = item.spec.min_segments - 1;
    const reach = 42 + (Number(id.slice(1)) % 11);
    // Leave visible paper between the round toes and the highest terrain stroke.
    const spineY = fmt(y(high) - 47 - 21);
    parts.push(
      `<g id="ghost" fill="none" stroke="${ink}" opacity=".70" stroke-linecap="round" stroke-width="10" stroke-dasharray="18 16"><path d="M154 ${spineY}h132"/>`,
    );
    for (let j = 0; j < legs; j++) {
      const along = legs === 1 ? 0.5 : j / (legs - 1);
      parts.push(`<path d="M${fmt(154 + 132 * along)} ${spineY}l${fmt((along - 0.5) * reach)} ${40 + (j % 2) * 7}"/>`);
    }
    parts.push('</g>');
  }
  parts.push('</svg>');
  return parts.join('');
}
export function makeThumbs() {
  const folder = root + 'thumbs/';
  mkdirSync(folder, { recursive: true });
  const written = new Set();
  for (let n = 1; n <= 33; n++) {
    const item = readItem(root + 'desk/items', 'e' + String(n).padStart(3, '0'));
    const course = JSON.parse(readFileSync(root + 'courses/' + item.spec.course + '.json'));
    const file = root + item.slot_path,
      g = existsSync(file) ? JSON.parse(readFileSync(file)) : null;
    // Every item detail retains its own usable request preview after filling.
    for (const [name, genome] of [['slot-' + item.item_id, null], ...(g ? [[item.item_id, g]] : [])]) {
      const svg = plate(item, genome, course) + '\n';
      if (Buffer.byteLength(svg) >= 20000) throw Error('preview too large for ' + name);
      written.add(name + '.svg');
      writeFileSync(folder + name + '.svg', svg);
    }
  }
  for (const name of readdirSync(folder))
    if (/^(slot-)?e\d{3}\.svg$/.test(name) && !written.has(name)) unlinkSync(folder + name);
}
if (import.meta.main) makeThumbs();
