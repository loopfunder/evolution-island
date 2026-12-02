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
test('history uses actual acceptance dates, represents a former occupant, and finishes at the local catalogue',async()=>{
  const {historyFrames}=await import('../src/station.js');
  const pieces=[slot('e001'),slot('e004')];
  const guide=historyFrames(pieces,{items:[
    {item_id:'e004',title:'Current',accepted_at:day(5),removed_at:null},
    {item_id:'e004',title:'Former',accepted_at:day(2),removed_at:day(4)},
    {item_id:'e008',title:'Other',accepted_at:day(1),removed_at:day(3)},
  ]});
  assert.deepEqual(guide.frame(0).ids,[]);
  assert.equal(guide.frame(2).former[0].title,'Other');
  assert.deepEqual(guide.frame(3).former.map(p=>p.title),['Other','Former']);
  assert.deepEqual(guide.frame(4).former.map(p=>p.title),['Former']);
  assert.deepEqual(guide.frame(guide.length).ids,['e001','e004']);
  const offline=historyFrames(pieces,null);
  assert.equal(offline.frame(1).date,null);
  assert.deepEqual(offline.frame(offline.length).ids,['e001','e004']);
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
