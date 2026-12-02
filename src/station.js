const states = new Set(['claimed', 'submitted', 'checked', 'agreeing']);
export const stationSlot = id => typeof id === 'string' && /^e(?:00[1-9]|0[12][0-9]|03[0-3])$/.test(id);
const handle = text => typeof text === 'string' && /^[~@]?[a-z\d][a-z\d-]{0,38}$/i.test(text) ? text : '';
const label = text => typeof text === 'string' ? text.slice(0, 160) : '';
const validDate = at => typeof at === 'string' && Number.isFinite(Date.parse(at));

export function readActivity(previous, reply) {
  if (!Array.isArray(reply?.live) || !Array.isArray(reply.events) || typeof reply.cursor !== 'string')
    throw Error('Invalid field station activity');
  const live = new Map(), changes = new Map(previous?.changes);
  for (const row of reply.live.slice(0, 200)) {
    if (stationSlot(row?.item_id) && states.has(row.state))
      live.set(row.item_id, {state:row.state, handle:handle(row.handle), title:label(row.title), since:row.since});
  }
  let seq = previous?.seq ?? -1;
  for (const e of reply.events.slice(-200)) {
    if (!Number.isSafeInteger(e?.seq) || e.seq <= seq || !stationSlot(e.item_id)) continue;
    seq = e.seq;
    if (e.kind === 'accepted' || e.kind === 'removed')
      changes.set(e.item_id, {seq, kind:e.kind, at:e.at, handle:handle(e.handle), title:label(e.title)});
  }
  return {cursor:reply.cursor, live, changes, seq};
}

// Pages can lag a withdrawal and its subsequent replacement. Preserve the
// withdrawn genome's identity across desk outages until the catalogue catches up.
export function publishedGuide(index, snapshot, withdrawn) {
  if (!snapshot) return index;
  const byId=new Map(index.creatures.map(p=>[p.genome.id,p]));
  for (const [id,event] of snapshot.changes) {
    const piece=byId.get(id);
    if (event.kind==='removed') {
      if(piece && !withdrawn.has(id)) withdrawn.set(id,JSON.stringify(piece.genome));
      if(!piece) withdrawn.delete(id);
    } else if(withdrawn.has(id) && (!piece || JSON.stringify(piece.genome)!==withdrawn.get(id))) {
      withdrawn.delete(id);
    }
  }
  const creatures=index.creatures.filter(p=>snapshot.changes.get(p.genome.id)?.kind!=='removed' && !withdrawn.has(p.genome.id));
  return creatures.length===index.creatures.length ? index : {...index,creatures};
}

export function historyFrames(pieces, timeline) {
  const ids = pieces.map(p => p.genome.id), published = new Set(ids);
  const current = new Set(), formerIds = new Set(), steps = [];
  for (const [occurrence,row] of (timeline?.items ?? []).slice(0,5000).entries()) {
    if (!stationSlot(row?.item_id) || !validDate(row.accepted_at)) continue;
    // A removed specimen never appears in the public replay; a refill arrives as a normal placement.
    const id = row.item_id;
    if (validDate(row.removed_at)) { formerIds.add(id); continue; }
    if (published.has(id)) current.add(id);
    else continue;
    const piece = {id, occurrence, former:false, title:label(row.title) || id, handle:handle(row.handle)};
    steps.push({piece, at:row.accepted_at, time:Date.parse(row.accepted_at)});
  }
  for (const p of pieces) {
    const id = p.genome.id;
    if (!current.has(id))
      steps.push({piece:{id, title:p.genome.title}, at:null, time:formerIds.has(id) ? Infinity : -Infinity});
  }
  steps.sort((a,b) => a.time - b.time);
  return {
    length:steps.length,
    frame(position) {
      const stop = Math.max(0,Math.min(steps.length,Math.trunc(position)));
      const visible = new Map();
      for (const step of steps.slice(0,stop)) {
        if (!step.removed) visible.set(step.piece.id,step.piece);
        else if (visible.get(step.piece.id) === step.piece) visible.delete(step.piece.id);
      }
      const former = [...visible.values()].filter(x=>x.former);
      return {ids:stop===steps.length ? ids : ids.filter(id=>visible.has(id) && !visible.get(id).former),
        former:stop===steps.length ? [] : former, date:steps[stop-1]?.at ?? null,
        title:steps[stop-1]?.piece.title};
    },
  };
}

// Founding specimens are built pieces that are not desk tickets. The contributors' built number and the
// open/ticket numbers come only from the desk's public board read; without it no open/ticket numbers show.
const FOUNDING = new Set(['e001','e002','e003']);
export function readBoard(reply) {
  if (reply?.project?.slug !== 'evolution-island' || !Array.isArray(reply.items)) throw Error('Invalid board');
  const items = new Map();
  for (const row of reply.items) if (stationSlot(row?.item_id) && typeof row.state === 'string') items.set(row.item_id, row.state);
  return items;
}
export function countLine(creatures, board) {
  const ids = creatures.map(p => p.genome.id);
  const word = n => n === 1 ? 'specimen' : 'specimens';
  if (!(board instanceof Map)) {
    const founding = ids.filter(id => FOUNDING.has(id)).length;
    return {built:ids.length+' '+word(ids.length)+' built', parts:founding+' founding, '+(ids.length-founding)+' by contributors', desk:''};
  }
  const states = [...board.values()];
  const founding = ids.filter(id => !board.has(id)).length;
  const merged = states.filter(s => s === 'merged').length;
  const open = states.filter(s => s === 'open').length;
  const built = founding+merged;
  return {built:built+' '+word(built)+' built', parts:founding+' founding, '+merged+' by contributors', desk:open+' open of '+states.length+' tickets'};
}
export const countText = line => line.built+': '+line.parts+(line.desk ? ' · '+line.desk : '');
// Slots offered for claiming: with the desk read, only tickets the board lists and has not merged.
export function offeredSlots(slots, builtIds, board) {
  const built = new Set(builtIds);
  return slots.filter(s => !built.has(s.item_id) && (!(board instanceof Map) || (board.has(s.item_id) && board.get(s.item_id) !== 'merged')));
}
export async function readBoardWithRetry(tries = 4, wait = ms => new Promise(r => setTimeout(r, ms))) {
  for (let attempt = 0; attempt < tries; attempt++) {
    try { return readBoard(await get(desk+'board&project=evolution-island')); }
    catch { if (attempt < tries-1) await wait(2000 * 2 ** attempt); }
  }
  return null;
}

async function get(url,signal) {
  const timeout = AbortSignal.timeout(7000);
  const response = await fetch(url,{credentials:'omit',cache:'no-cache',signal:signal ? AbortSignal.any([timeout,signal]) : timeout});
  if (!response.ok) throw Error('Unavailable');
  return response.json();
}
const desk='https://loopfunder.com/api/desk?action=';
export async function readTimeline() {
  try {
    const data=await get(desk+'timeline&project=evolution-island');
    return data.project==='evolution-island' && Array.isArray(data.items) ? data : null;
  } catch { return null; }
}

export function watchStation(update) {
  let timer, pending, failures=0, nextAttempt=0, activity=null;
  async function poll() {
    if (document.hidden || pending) return;
    const controller = new AbortController();
    pending=controller;
    const canRead=Date.now()>=nextAttempt;
    let reachable=!failures;
    const [index, next] = await Promise.allSettled([
      get('./creatures/index.json',controller.signal),
      canRead ? get(desk+'activity&project=evolution-island'+(activity?.cursor?'&since='+encodeURIComponent(activity.cursor):''),controller.signal)
        .then(reply=>readActivity(activity,reply)) : Promise.resolve(null),
    ]);
    if (controller.signal.aborted) return;
    if (canRead) {
      reachable=next.status==='fulfilled';
      if (reachable) {activity=next.value;failures=0;nextAttempt=0;}
      else {failures++;nextAttempt=Date.now()+Math.min(240000,15000*2**Math.min(4,failures));}
    }
    pending=null;
    update(index.status==='fulfilled' ? index.value : null,activity,reachable);
    timer=setTimeout(poll,15000);
  }
  function stop() { clearTimeout(timer);pending?.abort();pending=null; }
  document.addEventListener('visibilitychange',()=>{stop();if(!document.hidden)poll();});
  window.addEventListener('pagehide',stop);
  window.addEventListener('pageshow',e=>{if(e.persisted)poll();});
  void poll();
}

export function when(at) {
  if (!validDate(at)) return '';
  const min=Math.floor(Math.max(0,Date.now()-Date.parse(at))/60000);
  return min<1 ? 'just now' : min<60 ? min+' min ago' : min<1440 ? Math.floor(min/60)+' hr ago' : Math.floor(min/1440)+' d ago';
}
