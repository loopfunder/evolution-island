import { attachStation } from './station-view.js';
import { countLine, offeredSlots, readBoardWithRetry } from './station.js';
import { makeRun, surface, endpoints } from './physics.js';
const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const pretty = (s) =>
  s
    .split('-')
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');
const meters = (mm) => (mm / 1000).toFixed(2) + ' m';
const desk = 'https://loopfunder.com/help-build/evolution-island';
const colors = ['#497670', '#b3713d', '#6c8951', '#927048', '#6b7296'];
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
let historyIds=null, station, catalog, board=null,
  pieces,
  active,
  racers = [],
  frame = 0,
  running = false,
  speed = 1,
  raf = 0,
  racing = false,
  frames = [],
  end = 0;
const dialog = $('#detail');
async function init() {
  const response = await fetch('./creatures/index.json');
  if (!response.ok) throw Error('catalogue unavailable');
  catalog = await response.json();
  function useIndex(index) {
    catalog = index;
    pieces = catalog.creatures
      .slice()
      .sort(
        (a, b) =>
          ({ showcase: 0, standard: 1, starter: 2 })[a.spec.tier] -
            { showcase: 0, standard: 1, starter: 2 }[b.spec.tier] || a.genome.id.localeCompare(b.genome.id),
      );
    $('#habitats').textContent = Object.keys(catalog.courses).length;
    drawCount();
    heroPick();

    const order = [...new Set(pieces.map((p) => p.genome.course))];
    pieces.sort((a, b) => order.indexOf(a.genome.course) - order.indexOf(b.genome.course));
  }
  useIndex(catalog);
  readBoardWithRetry().then((items) => {
    board = items;
    drawCount();
    slots();
  });
  for (const course of Object.keys(catalog.courses)) $('#filter').add(new Option(pretty(course), course));
  $('#hab-race').onclick = () => {
    active = pieces.find((p) => p.genome.course === $('#filter').value);
    if (!active) return;
    history.pushState(null, '', '#' + active.genome.id);
    racing = true;
    openRun();
  };
  $('#filter').onchange = cards;
  $('#difficulty').onchange = slots;
  $('#watch').onclick = () => {
    if (pieces.length) location.hash = pieces[0].genome.id;
  };
  $('#watch').disabled = !pieces.length;
  cards();
  slots();
  route();
  station=attachStation({
    read:()=>catalog,
    display(index){useIndex(index);cards();slots();},
    frame(ids){historyIds=ids ? new Set(ids) : null;cards();},
  });
}
function drawCount() {
  const line = countLine(pieces, board);
  $('#count-built').textContent = line.built;
  $('#count-parts').textContent = ': ' + line.parts + (line.desk ? ' · ' : '');
  $('#count-desk').textContent = line.desk;
  $('#count-desk').hidden = !line.desk;
}
function cards() {
  const selection = $('#filter').value,
    shown = pieces.filter((p) => (!selection || p.genome.course === selection) && (!historyIds || historyIds.has(p.genome.id)));
  const cards = $('#cards');
  $('#hab-race').hidden = !selection || !shown.length;
  cards.innerHTML = shown
    .map(
      ({ genome: g, author, stats: s, preview }) =>
        `<a class="card" data-id="${g.id}" href="#${g.id}" aria-label="${esc(g.title)}, ${pretty(g.course)}, ${s.limbs} segments, ${meters(s.distance)}, ${g.controller.base_freq_mhz / 1000} hertz, by ${esc(author)}. Inspect specimen."><img width="440" height="208" src="./${preview}" alt=""><div class="card-body"><div class="meta">${pretty(g.course)} &nbsp; / &nbsp; ${g.id.toUpperCase()}</div><h3>${esc(g.title)}</h3><span class="by">Recorded by ${esc(author)}</span><div class="card-foot"><span><b>${(s.distance / 1000).toFixed(2)}</b> m travelled &nbsp;·&nbsp; ${s.limbs} segments</span><span class="open">Inspect ↗</span></div></div></a>`,
    )
    .join('');
  station?.decorate();
  $('#status').textContent = shown.length || historyIds
    ? ''
    : 'No specimens recorded here yet. Explore the open course slots below.';
}
function slots() {
  const matches = offeredSlots(catalog.slots, pieces.map((p) => p.genome.id), board)
    .filter((i) => i.detail.tier === $('#difficulty').value)
    .sort((a, b) => a.item_id.localeCompare(b.item_id));
  $('#openings').innerHTML = matches.length
    ? `<div class="slot-list">${matches.map((i) => `<details class="slot" data-id="${i.item_id}"><summary><img loading="lazy" src="./${i.detail.preview}" alt=""><span><strong>${esc(i.title)}</strong><span class="slot-meta">${i.item_id.toUpperCase()} · ${i.detail.tier} · ~${i.detail.effort.minutes} min</span><span class="slot-goal">Goal ${i.spec.target_mm / 1000} m</span></span></summary><div class="slot-info"><p>${esc(i.detail.summary)}</p><ul>${i.detail.needs.map((n) => '<li>' + esc(n) + '</li>').join('')}</ul><p>${i.points} points · ${esc(i.detail.effort.model)} compute. ${esc(i.detail.effort.why)}</p><p>Reserve this course on the desk and give its instructions to your agent.</p><a href="${desk}?claim=${encodeURIComponent(i.item_id)}">Claim this course slot ↗</a></div></details>`).join('')}</div>`
    : '<p>Every slot in this tier is filled.</p>';
  station?.decorate();
}
function stop() {
  running = false;
  cancelAnimationFrame(raf);
}
function route() {
  if (!pieces) return;
  const selected = pieces.find((p) => p.genome.id === location.hash.slice(1));
  if (!selected) {
    stop();
    if (dialog.open) dialog.close();
    return;
  }
  active = selected;
  racing = false;
  openRun();
}
function sequence(p) {
  const course = { ...catalog.courses[p.genome.course], ceiling: p.spec.ceiling },
    run = makeRun(p.genome, course, p.spec);
  const snapshots = [];
  const save = () =>
    snapshots.push({
      body: run.bodies.map((b) => [...endpoints(b), b.r]),
      distance: run.distance,
      energy: run.energy,
      torque: [...run.torque],
    });
  save();
  for (let i = 0; i < p.spec.ticks && !run.failed; i++) {
    run.step();
    save();
  }
  return snapshots;
}
function pedigree(p) {
  const parent = pieces.find((x) => x.genome.id === p.genome.parent_id);
  const children = pieces.filter((x) => x.genome.parent_id === p.genome.id);
  return (
    (parent
      ? 'Parent · <a href="#' + parent.genome.id + '">' + esc(parent.genome.title) + '</a>'
      : p.genome.parent_id
        ? 'Parent · ' + p.genome.parent_id + ' (archived)'
        : 'Founder · no parent recorded') +
    (children.length
      ? ' · Descendants ' +
        children.map((x) => '<a href="#' + x.genome.id + '">' + esc(x.genome.title) + '</a>').join(', ')
      : '')
  );
}
function openRun() {
  stop();
  const p = active,
    g = p.genome,
    s = p.stats;
  racers = racing ? pieces.filter((x) => x.genome.course === g.course) : [p];
  frames = racers.map(sequence);
  end = Math.max(...frames.map((f) => f.length - 1));
  frame = 0;
  speed = 1;
  const historical = ['e001', 'e002', 'e003'].includes(g.id) && !s.fieldNote;
  const note = historical ? g.description : s.fieldNote;
  const values = [
    [meters(s.distance), 'Final travel'],
    [s.limbs, 'Body segments'],
    [(g.controller.base_freq_mhz / 1000).toFixed(2) + ' Hz', 'Gait frequency'],
    [s.energy.toFixed(1) + ' J', 'Motor work'],
  ];
  $('#notebook').innerHTML =
    `<div class="meta">${g.id.toUpperCase()} &nbsp;/&nbsp; ${pretty(g.course)} &nbsp;/&nbsp; ${p.spec.tier}</div><h2 class="detail-title" id="spec-name">${racing ? pretty(g.course) + ' ghost race' : esc(g.title)}</h2><p class="by">Recorded by ${esc(p.author)} · ${p.spec.ticks / 60} second trial</p><p class="detail-copy">${racing ? 'Each lane follows a recorded creature from the same start signal. Compare their live distance readings.' : `${s.feet} limbs touched the ground during the ${p.spec.ticks / 60} second trial. The body travelled ${meters(s.distance)}.`}</p>
 ${racing || !note ? '' : `<details><summary>${historical ? 'Original field note' : 'Measured field note'}</summary><p id="field-note">${esc(note)}</p></details>` }
 <canvas class="stage" id="stage" width="840" height="270" role="img" aria-label="Side view of the articulated creatures replaying their fixed-step course."></canvas>
 <div class="controls"><button id="play" type="button">Play</button><button id="reset" aria-label="Restart replay">↺</button><button id="step" aria-label="Advance one frame">Step</button><input class="timeline" type="range" id="seek" min="0" max="${end}" value="0" aria-label="Replay tick"><select id="speed" aria-label="Replay speed"><option value="1">1×</option><option value="0.5">½×</option><option value="0.25">¼×</option></select><output class="readout" id="time"></output><label class="bone-toggle"><input type="checkbox" id="bones"> Skeleton</label></div><div id="race-key" class="race-key"></div>
 <div class="data-grid">${values.map(([v, k]) => '<div class="metric"><label>' + k + '</label><strong>' + v + '</strong></div>').join('')}</div><div class="detail-columns"><section><h3>Track record</h3><div class="by">Centre-of-mass travel · sampled every ½ s</div><canvas id="chart" class="chart" aria-label="Distance over time across the full run"></canvas><p class="by">${s.advances} advancing intervals · ${s.feet} limbs touched ground</p></section><section><h3>Motor activity</h3><div class="by">Applied hinge torque · mN·m</div>${g.body.limbs.map((l, i) => `<div class="motor">J${i + 1}<meter aria-label="Joint ${i + 1} applied torque" id="m${i}" min="0" max="${l.max_torque}" value="0"></meter><span id="v${i}">0</span></div>`).join('')}<div class="motor">Work <meter id="work" aria-label="Energy used of motor work budget" min="0" max="${(p.spec.max_power * p.spec.ticks) / 60}" value="0"></meter></div><span class="by" id="energy"></span></section></div><div class="line"><span class="by">${pedigree(p)}</span></div><div class="line"><a class="smallbutton" href="./creatures/${g.id}.json" download>Download genome ↓</a><button class="smallbutton" id="race">${racing ? 'Inspect specimen' : 'Race this habitat'} (${pieces.filter((x) => x.genome.course === g.course).length})</button><button class="smallbutton" id="prev" aria-label="Previous specimen">←</button><button class="smallbutton" id="next" aria-label="Next specimen">→</button></div>`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  $('#play').focus({ preventScroll: true });
  $('#play').onclick = toggle;
  $('#step').onclick = () => seek(Math.min(end, frame + 1));
  $('#reset').onclick = () => seek(0);
  $('#seek').oninput = (e) => seek(Number(e.target.value));
  $('#speed').onchange = (e) => {
    speed = Number(e.target.value);
  };
  $('#bones').onchange = render;
  $('#race').onclick = () => {
    racing = !racing;
    openRun();
  };
  $('#prev').onclick = () => advance(-1);
  $('#next').onclick = () => advance(1);
  render();
  if (!reduce.matches) toggle();
}
function advance(n) {
  location.hash = pieces[(pieces.indexOf(active) + n + pieces.length) % pieces.length].genome.id;
}
function seek(t) {
  stop();
  frame = t;
  render();
}
function toggle() {
  if (running) {
    stop();
    render();
    return;
  }
  if (frame >= end) frame = 0;
  running = true;
  const from = frame;
  let previous = performance.now(),
    fraction = 0;
  function update(now) {
    if (!running) return;
    fraction += Math.min(120, now - previous) * 0.06 * speed;
    previous = now;
    const stride = reduce.matches ? 15 : 1;
    if (fraction >= stride) {
      const n = Math.floor(fraction / stride) * stride;
      frame = Math.min(end, frame + n);
      fraction -= n;
      render();
    }
    if (frame >= end) {
      stop();
      render();
      return;
    }
    raf = requestAnimationFrame(update);
  }
  frame = from;
  render();
  raf = requestAnimationFrame(update);
}
function context(canvas, height) {
  const width = Math.round(canvas.getBoundingClientRect().width) || 340,
    ratio = Math.min(2, devicePixelRatio);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.height = height + 'px';
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width };
}
function drawLane(ctx, w, h, off, p, snap, idx, hero = false) {
  const tint = colors[idx % colors.length],
    course = { ...catalog.courses[p.genome.course], ceiling: p.spec.ceiling };
  const mid = snap.body.reduce((sum, b) => sum + (b[0] + b[2]) / 2, 0) / snap.body.length;
  const scale = Math.min(650, w / 1.03, h / 0.48),
    left = mid - (w * 0.42) / scale;
  const baseline = surface(course, mid).height;
  const ref = baseline < -2 ? snap.body[0][1] - 0.13 : baseline;
  const X = (x) => (x - left) * scale,
    Y = (y) => off + h * 0.72 - (y - ref) * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, off, w, h);
  ctx.clip();
  ctx.fillStyle = idx % 2 ? '#eee7d4' : '#e4ebdb';
  ctx.fillRect(0, off, w, h);
  ctx.strokeStyle = '#44694c22';
  ctx.lineWidth = 1;
  for (let m = Math.floor(left * 4); m <= (left + w / scale) * 4; m++) {
    ctx.beginPath();
    ctx.moveTo(X(m / 4), off);
    ctx.lineTo(X(m / 4), off + h);
    ctx.stroke();
  }
  const path = new Path2D();
  path.moveTo(-1, off + h);
  for (let x = -1; x <= w + 3; x += 2) path.lineTo(x, Y(surface(course, left + x / scale).height));
  path.lineTo(w + 3, off + h);
  path.closePath();
  ctx.fillStyle = '#b7b596';
  ctx.fill(path);
  ctx.strokeStyle = '#667d5d';
  ctx.stroke(path);
  ctx.save();
  ctx.clip(path);
  ctx.strokeStyle = '#717e5f77';
  for (let y = off + 9; y < off + h + 20; y += 9) {
    ctx.beginPath();
    for (let x = 0; x < w + 6; x += 5) ctx.lineTo(x, y + 3 * Math.sin(x / 50 + left + y / 30));
    ctx.stroke();
  }
  ctx.restore();
  if (course.ceiling) {
    ctx.fillStyle = '#6d7c65';
    ctx.fillRect(0, off, w, Math.max(0, Y(course.ceiling / 1000) - off));
  }
  const body = (parts, alpha) => {
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    for (const [ax, ay, bx, by, r] of [...parts].reverse()) {
      const a = X(ax),
        b = Y(ay),
        c = X(bx),
        d = Y(by);
      for (const [width, color] of [
        [Math.max(4, 2 * r * scale + 2), '#2c4237'],
        [Math.max(2, 2 * r * scale - 1), tint],
      ]) {
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(a, b);
        ctx.lineTo(c, d);
        ctx.stroke();
      }
      for (const [x, y] of [
        [a, b],
        [c, d],
      ]) {
        ctx.fillStyle = '#f3e5b8';
        ctx.beginPath();
        ctx.arc(x, y, Math.max(1.5, r * scale * 0.53), 0, 7);
        ctx.fill();
        ctx.fillStyle = '#354837';
        ctx.beginPath();
        ctx.arc(x, y, Math.max(0.8, r * scale * 0.21), 0, 7);
        ctx.fill();
      }
    }
  };
  if (reduce.matches && !hero) {
    for (const [back, alpha] of [
      [30, 0.12],
      [15, 0.23],
    ])
      if (frame >= back) body(frames[idx][Math.min(frames[idx].length - 1, frame - back)].body, alpha);
  }
  body(snap.body, 1);
  if (!hero && $('#bones').checked) {
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#f9f7cb';
    snap.body.forEach(([ax, ay, bx, by], i) => {
      ctx.beginPath();
      ctx.moveTo(X(ax), Y(ay));
      ctx.lineTo(X(bx), Y(by));
      ctx.stroke();
      ctx.font = 'bold 10px monospace';
      ctx.fillStyle = '#203e32';
      ctx.fillText(i ? 'J' + i : 'ROOT', X(ax) + 4, Y(ay) - 7);
    });
  }
  ctx.fillStyle = '#294035';
  ctx.font = 'bold 11px monospace';
  ctx.fillText(p.genome.id.toUpperCase() + '  /  ' + meters(snap.distance), 12, off + 18);
  ctx.fillRect(w - 19 - scale * 0.1, off + h - 13, scale * 0.1, 2);
  ctx.font = '10px monospace';
  ctx.fillText('10 cm', w - 50, off + h - 19);
  ctx.restore();
}
function render() {
  const h = racing
      ? Math.max(115, Math.min(210, 430 / racers.length))
      : Math.min(280, Math.max(175, dialog.clientWidth * 0.33)),
    { ctx, width } = context($('#stage'), Math.round(h * racers.length));
  const current = racers.map((_, i) => frames[i][Math.min(frame, frames[i].length - 1)]);
  racers.forEach((p, i) => drawLane(ctx, width, h, i * h, p, current[i], i));
  const which = racers.indexOf(active),
    snap = current[which];
  $('#race-key').textContent = racing
    ? racers.map((p, i) => p.genome.title + ' · ' + meters(current[i].distance)).join('   /   ')
    : '';
  $('#time').textContent = (frame / 60).toFixed(1) + ' / ' + end / 60 + ' s';
  $('#seek').value = frame;
  $('#play').textContent = running ? 'Pause' : frame === end ? 'Replay' : 'Play';
  snap.torque.forEach((v, i) => {
    $('#m' + i).value = Math.abs(v * 1000);
    $('#v' + i).textContent = Math.round(v * 1000);
  });
  $('#work').value = snap.energy;
  $('#energy').textContent = snap.energy.toFixed(2) + ' J used · ' + active.spec.max_power + ' W limit';
  const { ctx: c, width: w } = context($('#chart'), 87),
    samples = [[0, 0], ...active.samples],
    max = Math.max(50, ...samples.map((v) => v[0])),
    min = Math.min(0, ...samples.map((v) => v[0]));
  c.strokeStyle = '#32634e';
  c.lineWidth = 2;
  c.beginPath();
  samples.forEach((v, i) =>
    c.lineTo(6 + (i * (w - 12)) / (samples.length - 1), 78 - (66 * (v[0] - min)) / (max - min)),
  );
  c.stroke();
  c.fillStyle = '#97502a';
  c.fillRect(6 + (w - 12) * Math.min(frame / active.spec.ticks, 1), 4, 1.5, 78);
}
function closeDetail() {
  stop();
  if (dialog.open) dialog.close();
  if (active && location.hash === '#' + active.genome.id)
    history.replaceState(null, '', location.pathname + location.search + '#guide');
}
$('#close').onclick = closeDetail;
dialog.addEventListener('cancel', (e) => {
  e.preventDefault();
  closeDetail();
});
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeDetail();
  }
});
window.addEventListener('resize', () => {
  if (dialog.open) render();
});
window.addEventListener('hashchange', route);
document.addEventListener('keydown', (e) => {
  if (!dialog.open || e.altKey || e.ctrlKey || e.metaKey || /INPUT|SELECT/.test(e.target.tagName)) return;
  if (e.code === 'Space' && !(e.target.tagName === 'BUTTON' && e.target.id !== 'play')) {
    e.preventDefault();
    toggle();
  } else if (e.key.toLowerCase() === 'r') seek(0);
  else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    advance(e.key === 'ArrowRight' ? 1 : -1);
  } else if (e.key === '1' || e.key === '2') {
    speed = e.key === '1' ? 1 : 0.5;
    $('#speed').value = speed;
  }
});
reduce.addEventListener('change', () => {
  if (dialog.open && reduce.matches) seek(frame);
});
// The hero shows real built specimens: each lane replays a published genome through the same physics
// and renderer as the observation room. Contributors' specimens lead, then the furthest travellers.
const heroCanvas = $('#hero-stage');
let heroLanes = [], heroKey = '', heroTick = 0, heroRaf = 0, heroVisible = true, heroLast = 0;
function heroPick() {
  const lead = pieces
    .slice()
    .sort((a, b) => (a.author === 'Loopfunder') - (b.author === 'Loopfunder') || b.stats.distance - a.stats.distance)
    .slice(0, innerWidth < 720 ? 2 : 3);
  const key = lead.map((p) => p.genome.id + ':' + p.stats.distance).join('|');
  if (key === heroKey) return;
  heroKey = key;
  heroLanes = lead.map((p) => ({ p, snaps: sequence(p) }));
  heroTick = reduce.matches ? Math.round(Math.max(...heroLanes.map((l) => l.snaps.length)) * 0.6) : 0;
  $('#hero-key').textContent = lead.map((p) => p.genome.title + ' · ' + p.author).join('  /  ');
  heroDraw();
}
function heroDraw() {
  if (!heroLanes.length) return;
  const lane = innerWidth < 720 ? 118 : 132;
  const { ctx, width } = context(heroCanvas, lane * heroLanes.length);
  heroLanes.forEach(({ p, snaps }, i) => drawLane(ctx, width, lane, i * lane, p, snaps[Math.min(heroTick % (snaps.length + 90), snaps.length - 1)], i, true));
}
function heroLoop(now) {
  heroRaf = 0;
  if (!heroVisible || document.hidden || reduce.matches || dialog.open) return;
  if (now - heroLast > 30) {
    heroTick += Math.min(4, Math.max(1, Math.round((now - heroLast) / 16.7)));
    heroLast = now;
    heroDraw();
  }
  heroRaf = requestAnimationFrame(heroLoop);
}
function heroStart() {
  if (!heroRaf && heroLanes.length && !reduce.matches) {
    heroLast = performance.now();
    heroRaf = requestAnimationFrame(heroLoop);
  }
}
new IntersectionObserver((entries) => {
  heroVisible = entries.some((e) => e.isIntersecting);
  if (heroVisible) heroStart();
}).observe(heroCanvas);
document.addEventListener('visibilitychange', heroStart);
dialog.addEventListener('close', heroStart);
reduce.addEventListener('change', () => { heroDraw(); heroStart(); });
let heroWidth = innerWidth;
window.addEventListener('resize', () => {
  if (!pieces) return;
  if ((heroWidth < 720) !== (innerWidth < 720)) heroKey = '';
  heroWidth = innerWidth;
  heroPick();
  heroDraw();
});
init()
  .then(() => {
    heroPick();
    heroStart();
  })
  .catch((e) => {
  $('#status').textContent = 'The catalogue could not be loaded. Refresh to try again.';
  console.error(e);
});
