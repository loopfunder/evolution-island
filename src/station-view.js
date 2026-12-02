import {historyFrames,publishedGuide,readTimeline,watchStation,when} from './station.js';
import {stationVisitors} from './visitors.js';

export function attachStation({read,display,frame}) {
  const id=name=>document.getElementById(name), reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const visitors=stationVisitors(id('visitors'),id('people'));
  let lastIndex=read(), shown=JSON.stringify(lastIndex), state, online=false;
  let previousHabitat='';
  let inHistory=false, source, book, playback, epoch=0;
  const withdrawn=new Map();
  const range=id('history-scrub'), events=id('activity-feed');
  function liveText(){
    const lines=[];
    if(online){
      for(const [key,row] of state.live) {
        const status=row.state==='claimed'?'claimed':'being checked';
        lines.push(key+' '+status+(row.handle?' · '+row.handle:'')+(when(row.since)?' · '+when(row.since):''));
      }
      for(const [key,e] of [...state.changes].filter(([,item])=>item.kind==='accepted').sort((a,b)=>b[1].seq-a[1].seq).slice(0,4)){
        const published=read().creatures.some(p=>p.genome.id===key),who=e.handle?' by '+e.handle:'';
        lines.push((e.title||key)+(published?' placed':' accepted, awaiting publication')+who+(when(e.at)?' · '+when(e.at):''));
      }
    }
    const text=lines.join(' • ') || (online?'No courses are being built right now.':'Showing the published field guide. Live activity is unavailable.');
    if(events.textContent!==text)events.textContent=text;
  }
  function decorate(){
    for(const entry of document.querySelectorAll('#openings .slot, #cards .card')){
      const key=entry.dataset.id, row=!inHistory && online ? state?.live.get(key):null;
      const arrival=!inHistory && online ? state?.changes.get(key):null;
      const isCard=entry.classList.contains('card');
      const badgeText=!isCard && row ? (row.state==='claimed'?'Claimed':'Being checked')+(row.handle?' · '+row.handle:'')
        : isCard && arrival?.kind==='accepted' ? 'Placed'+(arrival.handle?' by '+arrival.handle:'') : '';
      const badge=entry.querySelector('.station-badge');
      if(!isCard && row)entry.dataset.state=row.state;else delete entry.dataset.state;
      if(isCard && badgeText)entry.dataset.arrived='';else delete entry.dataset.arrived;
      if(badgeText) {
        const target=badge??document.createElement('span');
        if(!badge){target.className='station-badge';entry.querySelector(isCard?'.card-body':'summary > span').append(target);}
        if(target.textContent!==badgeText)target.textContent=badgeText;
        target.title=badgeText;
      } else badge?.remove();
    }
    visitors.paint();
  }
  function liveIndex() {
    return publishedGuide(lastIndex,state,withdrawn);
  }
  function drawLive(){
    const published=liveIndex(),signature=JSON.stringify(published);
    if(signature!==shown){shown=signature;display(published);}
    decorate();liveText();
  }
  function stop(){ clearTimeout(playback);playback=null;id('history-play').textContent='Play'; }
  function seek(pos) {
    if(!book)return;
    let part=book.frame(pos);
    if(pos===book.length){
      const latest=liveIndex(), signature=JSON.stringify(latest);
      if(signature!==shown){shown=signature;display(latest);}
      part={...part,ids:latest.creatures.map(p=>p.genome.id),former:[]};
    }
    frame(part.ids);
    const former=id('former');
    former.replaceChildren(...part.former.map(p=>{
      const li=document.createElement('li');
      li.textContent=p.title+' · previous specimen'+(p.handle?' · '+p.handle:'');
      return li;
    }));
    former.hidden=!part.former.length;
    range.value=pos;
    const date=part.date?new Date(part.date).toLocaleString('en',{timeZone:'UTC',dateStyle:'medium',timeStyle:'short'})+' UTC':
      pos===0?'Before the first specimen':'Published order · dates unavailable';
    const count=part.ids.length+part.former.length;
    const info=[date,count+(count===1?' specimen':' specimens')];
    if(pos===book.length)info.push(book.partial?'Latest published guide · partial history':'Latest published guide');
    if(part.title && part.date)info.push((part.removed?'Removed ':'Placed ')+part.title);
    const text=info.join(' · ');
    range.setAttribute('aria-valuetext',text);id('history-count').textContent=text;
  }
  function play(){
    if(!book?.length)return;
    if(+range.value===book.length)seek(0);
    id('history-play').textContent='Pause';
    function schedule(){
      const speed=Number(id('history-speed').value);
      const delay=Math.min(250,40000/book.length)/speed;
      playback=setTimeout(()=>{
        const next=Number(range.value)+1;
        seek(next);
        if(next>=book.length)stop();else schedule();
      },delay);
    }
    schedule();
  }
  async function mode(active,focus=false){
    if(active===inHistory)return;
    inHistory=active;const generation=++epoch;
    stop();book=null;
    id('history-link').hidden=active;id('return-live').hidden=!active;id('history-tools').hidden=!active;
    id('visitors').hidden=active;events.hidden=active;id('slots').hidden=active;
    id('station-title').textContent=active?'Collection history':'Happening now';
    visitors.setHistory(active);
    const habitat=id('filter');
    if(active){previousHabitat=habitat.value;habitat.value='';}
    else habitat.value=previousHabitat;
    habitat.disabled=active;
    if(focus)id(active?'return-live':'history-link').focus();
    if(!active){id('former').hidden=true;frame(null);drawLive();return;}
    frame([]);range.disabled=true;id('history-play').disabled=true;id('history-count').textContent='Loading collection history…';
    source??=readTimeline();
    const timeline=await source;
    if(generation!==epoch)return;
    book=historyFrames(liveIndex().creatures,timeline);
    book.partial=Boolean(timeline?.truncated);
    range.max=book.length;range.disabled=!book.length;id('history-play').disabled=!book.length;
    seek(0);
    if(!reduced.matches && !document.hidden)play();
  }
  function nav(active){
    const url=new URL(location.href);url.hash='guide';
    if(active)url.searchParams.set('replay','1');else url.searchParams.delete('replay');
    history.pushState(null,'',url);void mode(active,true);
  }
  id('history-link').onclick=e=>{if(e.ctrlKey||e.altKey||e.shiftKey||e.metaKey)return;e.preventDefault();nav(true);};
  id('return-live').onclick=e=>{if(e.ctrlKey||e.altKey||e.shiftKey||e.metaKey)return;e.preventDefault();nav(false);};
  range.oninput=()=>{stop();seek(+range.value);};
  id('history-play').onclick=()=>{if(playback)stop();else play();};
  id('history-speed').onchange=()=>{if(playback){stop();play();}};
  window.addEventListener('popstate',()=>{void mode(new URL(location.href).searchParams.get('replay')==='1');});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
  reduced.addEventListener('change',()=>{if(reduced.matches)stop();});
  watchStation((next,snapshot,reachable)=>{
    if(next && Array.isArray(next.creatures) && Array.isArray(next.slots) && next.courses)lastIndex=next;
    state=snapshot;online=reachable;
    if(!inHistory)drawLive();
    else if(book && Number(range.value)===book.length)seek(book.length);
  });
  if(new URL(location.href).searchParams.get('replay')==='1'){
    void mode(true);id('station').scrollIntoView({behavior:'instant',block:'start'});
  }
  return {decorate};
}
