import assert from 'node:assert/strict';
import test from 'node:test';

const day=n=>new Date(Date.UTC(2026,11,n)).toISOString();
const slot=(id)=>({genome:{id,title:'Specimen '+id}});
test('the live desk snapshot keeps in-flight markers, deduplicates events and retires the marker on release',async()=>{
  const {readActivity}=await import('../src/station.js');
  const row={item_id:'e005',handle:'~ada',state:'claimed',since:day(1)};
  const accepted={seq:19,kind:'accepted',item_id:'e004',title:'Measured walker',handle:'~luis',at:day(2)};
  let state=readActivity(null,{cursor:'a',live:[row],events:[]});
  assert.equal(state.live.get('e005').state,'claimed');
  state=readActivity(state,{cursor:'b',live:[{...row,state:'submitted'}],events:[accepted]});
  assert.equal(state.live.get('e005').state,'submitted');
  state=readActivity(state,{cursor:'c',live:[],events:[accepted,{...accepted,item_id:'e005',seq:21,kind:'released'}]});
  assert.equal(state.live.size,0);
  assert.equal(state.changes.get('e004').handle,'~luis');
  assert.equal(state.changes.size,1);
  const removed=readActivity(state,{cursor:'d',live:[],events:[{...accepted,seq:22,kind:'removed'}]});
  assert.equal(removed.changes.get('e004').kind,'removed');
});
test('history uses actual acceptance dates, leaves removed specimens out, and finishes at the local catalogue',async()=>{
  const {historyFrames}=await import('../src/station.js');
  const pieces=[slot('e001'),slot('e004')];
  const guide=historyFrames(pieces,{items:[
    {item_id:'e004',title:'Current',accepted_at:day(5),removed_at:null},
    {item_id:'e004',title:'Former',accepted_at:day(2),removed_at:day(4)},
    {item_id:'e008',title:'Other',accepted_at:day(1),removed_at:day(3)},
  ]});
  assert.equal(guide.length,2);
  assert.deepEqual(guide.frame(0).ids,[]);
  assert.deepEqual(guide.frame(1).ids,['e001']);
  assert.deepEqual(guide.frame(1).former,[]);
  assert.equal(guide.frame(2).title,'Current');
  assert.equal('removed' in guide.frame(2),false);
  assert.deepEqual(guide.frame(guide.length).ids,['e001','e004']);
  for(let i=0;i<=guide.length;i++) assert.ok(!['Former','Other'].includes(guide.frame(i).title));
  const offline=historyFrames(pieces,null);
  assert.equal(offline.frame(1).date,null);
  assert.deepEqual(offline.frame(offline.length).ids,['e001','e004']);
});

test('one count line separates founding specimens from contributors and takes open and ticket numbers only from the desk',async()=>{
  const {readBoard,countLine,countText,offeredSlots}=await import('../src/station.js');
  const creatures=['e001','e002','e003','e014'].map(slot);
  const reply={project:{slug:'evolution-island'},items:[
    {item_id:'e014',state:'merged'},...Array.from({length:28},(_,i)=>({item_id:'e0'+String(i+5).padStart(2,'0'),state:'open'})).filter(r=>r.item_id!=='e014'),
    {item_id:'e033',state:'taken'}]};
  const board=readBoard(reply);
  assert.equal(countText(countLine(creatures,board)),'4 specimens built: 3 founding, 1 by contributors · 27 open of 29 tickets');
  assert.equal(countText(countLine(creatures,null)),'4 specimens built: 3 founding, 1 by contributors');
  assert.doesNotMatch(countText(countLine(creatures,null)),/open|ticket/);
  assert.throws(()=>readBoard({project:{slug:'other'},items:[]}));
  const slots=['e004','e005','e014','e033'].map(item_id=>({item_id}));
  assert.deepEqual(offeredSlots(slots,['e014'],board).map(s=>s.item_id),['e005','e033']);
  assert.deepEqual(offeredSlots(slots,['e014'],null).map(s=>s.item_id),['e004','e005','e033']);
});

test('a recorded withdrawal hides stale art across disconnects until Pages stops serving that installation',async()=>{
  const {publishedGuide,readActivity}=await import('../src/station.js');
  const initial={creatures:[slot('e001'),slot('e005')],slots:[]};
  const withdrawn=readActivity(null,{cursor:'a',live:[],events:[{kind:'removed',item_id:'e005',seq:4,at:day(2)}]});
  const history=new Map();
  assert.deepEqual(publishedGuide(initial,withdrawn,history).creatures.map(p=>p.genome.id),['e001']);
  assert.deepEqual(publishedGuide(initial,withdrawn,history).creatures.map(p=>p.genome.id),['e001']);
  const replacement=readActivity(withdrawn,{cursor:'b',live:[],events:[{kind:'accepted',item_id:'e005',seq:6,at:day(3)}]});
  assert.deepEqual(publishedGuide(initial,replacement,history).creatures.map(p=>p.genome.id),['e001']);
  const fresh={...initial,creatures:[slot('e001'),{genome:{id:'e005',title:'New occupant'}}]};
  assert.deepEqual(publishedGuide(fresh,replacement,history),fresh);
  assert.deepEqual(publishedGuide(fresh,replacement,history),fresh);
});
