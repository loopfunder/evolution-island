import { stationSlot } from './station.js';

export function stationVisitors(toggle, count) {
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  let wanted=!motion.matches, history=false, connection, snapshot, generation=0;
  function paint() {
    document.querySelectorAll('.visitor-marker').forEach(node=>node.remove());
    count.textContent='';
    if (!wanted || history || !snapshot?.enabled || !Array.isArray(snapshot.visitors)) return;
    const n=snapshot.count;
    if (Number.isSafeInteger(n) && n>=0) count.textContent=n+(n===1?' person here':' people here');
    for(const person of snapshot.visitors.slice(0,50)) {
      if (!person || person.key===snapshot.selfKey || !stationSlot(person.slot) ||
          !Number.isFinite(person.x) || !Number.isFinite(person.y)) continue;
      const anchor=document.querySelector('[data-id="'+person.slot+'"]');
      if(!anchor) continue;
      const dot=document.createElement('span');
      dot.className='visitor-marker';dot.title='A visitor is looking here';
      dot.setAttribute('role','img');dot.setAttribute('aria-label',dot.title);
      dot.style.left=Math.min(96,Math.max(4,person.x*100))+'%';
      dot.style.top=Math.min(96,Math.max(4,person.y*100))+'%';
      anchor.append(dot);
    }
  }
  function leave() {
    const old=connection;connection=null;snapshot=null;
    try {Promise.resolve(old?.leave()).catch(()=>{});} catch {}
    paint();
  }
  async function refresh() {
    const turn=++generation;
    leave();
    toggle.setAttribute('aria-pressed',String(wanted));
    toggle.textContent=wanted?'Hide visitors':'Show visitors';
    if(!wanted || history || document.hidden) return;
    try {
      const api=await import('https://loopfunder.com/js/world-presence.js');
      if(turn!==generation) return;
      const current=api.createPresence();
      connection=current;
      await current.join('evolution-island',{onChange(data){
        if(turn!==generation)return;
        snapshot=data;paint();
      }});
    } catch {if(turn===generation)leave();}
  }
  function move(event) {
    if(!connection || history || document.hidden) return;
    const card=event.target.closest?.('[data-id]');
    if(!card || !stationSlot(card.dataset.id))return;
    const rect=card.getBoundingClientRect(),pointer=event.type==='pointermove';
    if(!rect.width || !rect.height)return;
    connection.move({slot:card.dataset.id,x:pointer?(event.clientX-rect.left)/rect.width:.5,y:pointer?(event.clientY-rect.top)/rect.height:.5});
  }
  toggle.onclick=()=>{wanted=!wanted;void refresh();};
  motion.addEventListener('change',()=>{wanted=!motion.matches;void refresh();});
  document.addEventListener('visibilitychange',refresh);
  document.addEventListener('focusin',move);
  document.addEventListener('pointermove',move);
  window.addEventListener('pagehide',()=>{generation++;leave();});
  window.addEventListener('pageshow',event=>{if(event.persisted)void refresh();});
  void refresh();
  return {paint,setHistory(active){if(active!==history){history=active;void refresh();}}};
}
