import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {localSnapshot} from '../lib/local.mjs';
import {snapshot,bytes,safeName,sha256} from '../lib/io.mjs';
import {audit,plainCable} from '../lib/audit.mjs';
import {parseBoard,lookup} from '../lib/eda.mjs';
const root=new URL('../examples/',import.meta.url);
const source=async name=>fs.readFile(new URL(name,root),'utf8');
async function check(name='good',mutations={}) {
  const io=snapshot(async path=>{
    const s=await source(path);
    return bytes(Object.hasOwn(mutations,path)?mutations[path](s):s);
  });
  return audit(io,name+'.json');
}
for (const [name,outcome,p,f,r,plan] of [
  ['good','PASS',6,0,0,'CLEAN'],['swap','FAIL',4,2,0,'UNIQUE'],
  ['fixed','PASS',6,0,0,'CLEAN'],['rename','PASS',6,0,0,'CLEAN'],
  ['stale','FAIL',5,1,0,'BLOCKED'],['unknown','REVIEW',5,0,1,'BLOCKED'],
  ['rail','FAIL',4,2,0,'BLOCKED'],['lost','FAIL',5,1,0,'BLOCKED'],
  ['clash','FAIL',5,1,0,'BLOCKED'],['merge','FAIL',4,2,0,'BLOCKED'],
  ['chip','FAIL',4,2,0,'UNIQUE']
]) test(name+' → '+outcome,async()=>{
  const {io,file}=await localSnapshot(fileURLToPath(new URL(name+'.json',root)));
  const report=await audit(io,file);
  assert.equal(report.status,outcome);
  assert.deepEqual(report.count,{PASS:p,FAIL:f,REVIEW:r});
  assert.equal(report.plan.state,plan);
  assert.equal(report.files.length,10);
  assert(report.files.every(f=>/^[0-9a-f]{64}$/.test(f.sha256)));
});
test('round-trip a proposed cable through the external CSV loader',async()=>{
  const a=await check('swap');
  assert.deepEqual(a.plan.changes,[
    {wire:'TX',side:'left',from:'2',to:'3'},{wire:'RX',side:'left',from:'3',to:'2'}
  ]);
  assert.equal(a.plan.verified,'PASS');
  const text=plainCable(a.plan.proposal);
  assert.equal(await sha256(bytes(text)),a.plan.sha256);
  assert.equal(text,await source('revised.csv'));
  const b=await check('swap',{'straight.csv':()=>text});
  assert.equal(b.status,'PASS');
  assert.equal(a.status,'FAIL');
});
test('records the series component and both .ioc witnesses with line numbers',async()=>{
  const a=await check(), tx=a.rows[1];
  assert.deepEqual(tx.left.via.map(e=>[e.from.ref,e.from.pin,e.to.pin]),[['R1','2','1']]);
  assert.equal(tx.left.firmware.line,4);
  assert.equal(tx.right.firmware.line,5);
  assert.equal(tx.left.firmware.mapLine,2);
  assert.equal(tx.left.firmware.gpio,'PA9');
  assert.equal(tx.right.firmware.actual,'USART1_RX');
  assert.equal(tx.intentLine,3);
  assert.equal(tx.cableLine,3);
});
test('no implicit resistor traversal',async()=>{
  const r=await check('good',{'good.json':s=>{const d=JSON.parse(s);delete d.left.bridges;return JSON.stringify(d);}});
  assert.equal(r.rows[1].status,'FAIL');
  assert.equal(r.plan.state,'NONE');
});
test('an extra cable wire cannot give a clean verdict',async()=>{
  const r=await check('good',{'straight.csv':s=>s+'other,7,7\n'});
  assert.equal(r.status,'FAIL');assert(r.globalIssues.some(x=>x.code==='EXTRA_WIRE'));
});
test('unlocked power pin rejected',async()=>{
  await assert.rejects(check('good',{'intent.csv':s=>s.replace(',,,1,1',',,,,1')}),{code:'UNLOCKED_RAIL'});
});
test('the MCU package is checked as well as the signal',async()=>{
  const r=await check('good',{'fw/control.ioc':s=>s.replace('LQFP48','LQFP64')});
  assert(r.rows[1].issues.some(x=>x.code==='FW_ID'));
  assert.equal(r.plan.state,'BLOCKED');
});
test('a missing mapping is not counted as a pass',async()=>{
  const r=await check('good',{'fw/pads.csv':s=>s.replace('30,PA9\n','')});
  assert.equal(r.status,'REVIEW');
  assert.equal(r.count.REVIEW,2);
});
test('reject ambiguous ioc and duplicate wire identity',async()=>{
  await assert.rejects(check('good',{'fw/control.ioc':s=>s+'PA9.Signal=GPIO_Output'}),{code:'DUPLICATE_IOC'});
  await assert.rejects(check('good',{'straight.csv':s=>s+'TX,4,1'}),{code:'DUPLICATE_KEY'});
});
test('disallow unsafe relative names',()=>{
  for (const s of ['../a','./a','C:/temp/a','/a','a\\b','CON.txt','x:stream','a//b','a/.. /b','nul'])
    assert.throws(()=>safeName(s));
});
test('wrong board, malformed record and duplicate reference are rejected',async()=>{
  const key='revA/pcb/Control.epcb2';
  await assert.rejects(check('good',{[key]:s=>s.replace('"uuid":"','"uuid":"bad')}),{code:'PCB_UUID'});
  await assert.rejects(check('good',{[key]:s=>s+'broken|'}),{code:'BAD_RECORD'});
  await assert.rejects(check('good',{[key]:s=>s.replace('"value":"R1"','"value":"J1"')}),{code:'DUPLICATE_REF'});
});
test('a selected record can be deleted or superseded; library attributes stay local',async()=>{
  const src=await source('revA/pcb/Control.epcb2');
  const meta={file:'p',uuid:JSON.parse(src.split('\n')[0].split('||')[1].slice(0,-1)).uuid};
  const pad=src.split('\n').find(line=>line.includes('PAD_NET'));
  const h=JSON.parse(pad.split('||')[0]);
  const tomb=JSON.stringify({...h,ticket:500})+'|||\n';
  const b=parseBoard('{"type":"DOCHEAD"}||{"docType":"SYMBOL"}|\n'+pad+'\n'+src+tomb+pad.replace('"ticket":11','"ticket":99'),meta);
  assert.equal(lookup(b,'U1','18').issue,'NO_PAD');
  const dup=JSON.stringify({...h,ticket:501,id:h.id.replace('"e1"','"foreign"')})+'||{"padNet":"OTHER"}|';
  assert.equal(lookup(parseBoard(src+dup,meta),'U1','18').issue,'MULTI_NET');
});
