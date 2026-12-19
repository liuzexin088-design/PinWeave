import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {localSnapshot} from '../lib/local.mjs';
import {audit} from '../lib/audit.mjs';
import {loadBoard} from '../lib/eda.mjs';
import {compareConnector,compareReports} from '../lib/diff.mjs';

const input=p=>localSnapshot(fileURLToPath(new URL('../examples/'+p,import.meta.url)));
async function board(name) {
  const {io,file}=await input(name+'/Control.eprj3');
  return loadBoard(io,file);
}
async function result(name) {
  const {io,file}=await input(name+'.json');
  return audit(io,file);
}

test('pad identity distinguishes pin swaps from net relabeling',async()=>{
  const original=await board('revA'), alt=await board('revB');
  const d=compareConnector(original,alt,'J1');
  assert.deepEqual([d.status,d.count.CHANGED,d.count.SAME],['CHANGED',2,4]);
  assert.deepEqual(d.rows[1].movedTo,['3']);
  assert.deepEqual(d.rows[2].movedTo,['2']);
  const rename=compareConnector(original,await board('renamed'),'J1');
  assert.equal(rename.status,'RENAMED');
  assert.equal(rename.count.RENAMED,6);
});
test('chip-only swap with constant connector net names is not a rename',async()=>{
  const d=compareConnector(await board('revA'),await board('silicon'),'J1');
  assert.equal(d.rows[2].old.net,d.rows[2].now.net);
  assert.equal(d.rows[2].status,'CHANGED');
  const change=compareReports(await result('good'),await result('chip'));
  assert.deepEqual(change.deltas.map(d=>d.wire),['TX','RX']);
  assert(change.deltas.every(d=>d.changes.some(c=>c.type==='ENDPOINT')));
});
test('changes to a connector identity or an isolated pad cannot look like a clean result',async()=>{
  const a=await board('revA'),b=await board('revA');
  b.refs.get('J1').device='other';
  assert.equal(compareConnector(a,b,'J1').identityChanged,true);
  b.refs.get('J1').device=a.refs.get('J1').device;
  b.refs.get('J1').pads.get('2').net='';
  assert.equal(compareConnector(a,b,'J1').status,'REVIEW');
  assert.equal(compareConnector(a,b,'Jx','J1').count.ADDED,6);
  assert.throws(()=>compareConnector(a,b,'Jx'),{code:'NO_REF'});
});
test('paired audits tell configuration changes from cable edits',async()=>{
  const a=await result('good');
  const fw=compareReports(a,await result('stale'));
  assert.equal(fw.deltas.length,1);
  assert.deepEqual(fw.deltas[0].changes.map(c=>c.type),['FW','STATUS']);
  const same=compareReports(a,await result('rename'));
  assert(same.deltas.length===6&&same.deltas.every(d=>d.renameOnly));
  const repaired=compareReports(await result('swap'),await result('fixed'));
  assert.equal(repaired.deltas.length,2);
  assert(repaired.deltas.every(d=>d.changes.some(c=>c.type==='CABLE')));
  assert.equal(repaired.scopeChanged,false);
  const changed=structuredClone(a);
  changed.rows.shift();
  assert.equal(compareReports(a,changed).scopeChanged,true);
});
