// Combine an unmodified third-party board with a local passive probe fixture.
// The case file and cable table live in memory. No edits to the EDA project.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {localSnapshot} from '../lib/local.mjs';
import {snapshot,bytes,need} from '../lib/io.mjs';
import {audit,describe,plainCable} from '../lib/audit.mjs';
import {listBoards} from '../lib/eda.mjs';

const project=process.argv[2];
if (!project) throw Error('node scripts/verify-jig.mjs <路径>/RA6E2.eprj3');
const {io:original,file}=await localSnapshot(project);
const boards=await listBoards(original,file);
assert.equal(original.files()[0].sha256,'a4b1f839d15161699fb45189b556bd2dc7ce4ab0a65726cb2833e0cefaf7222a');
const intent=[
  'wire,kind,left_endpoint,right_endpoint,left_signal,right_signal,lock_left,lock_right',
  'REF,ground,U1.6,TP1.1,,,1,1',
  'CLK,signal,U1.24,TP2.1,,,,',
  'DIO,signal,U1.25,TP3.1,,,,',
  'VREF,power,U1.9,TP4.1,,,4,4'
].join('\n');
const normal='wire,left_pin,right_pin\nREF,1,1\nCLK,2,2\nDIO,3,3\nVREF,4,4\n';
const wrong=normal.replace('CLK,2,2','CLK,2,3').replace('DIO,3,3','DIO,3,2');
const rail=normal.replace('REF,1,1','REF,1,4').replace('VREF,4,4','VREF,4,1');
const fixture=new URL('../examples/jig/',import.meta.url);
const witnesses=[];
for (const pcb of boards) {
  const spec={
    format:'pinweave/1',title:'RA6E2 · '+pcb.title+' × 测试转接板',
    left:{project:file,pcb:pcb.title,connector:'H1'},
    right:{project:'jig/Bed.eprj3',connector:'J9'},
    intent:'probe.csv',cable:'cable.csv'
  };
  async function run(cable) {
    const sources=new Map([['probe.csv',intent],['cable.csv',cable],['probe.json',JSON.stringify(spec)]]);
    const io=snapshot(async p=>{
      if(sources.has(p))return bytes(sources.get(p));
      if(p==='jig/Bed.eprj3' || p==='jig/pcb/Bed.epcb2')return readFile(new URL(p.slice(4),fixture));
      need(p===file||p===pcb.file,'UNEXPECTED','Unexpected input');
      return bytes(await original.text(p));
    });
    const report=await audit(io,'probe.json');
    for(const src of original.files().filter(x=>x.path===pcb.file||x.path===file))
      assert.equal(src.sha256,report.files.find(x=>x.path===src.path).sha256);
    return report;
  }
  const good=await run(normal);
  assert.equal(good.status,'PASS');
  const fault=await run(wrong);
  assert.deepEqual(fault.count,{PASS:2,FAIL:2,REVIEW:0});
  assert.deepEqual(fault.plan.changes,[
    {wire:'CLK',side:'right',from:'3',to:'2'},
    {wire:'DIO',side:'right',from:'2',to:'3'}
  ]);
  const recovered=await run(plainCable(fault.plan.proposal));
  assert.equal(recovered.status,'PASS');
  const protectedCase=await run(rail);
  assert.equal(protectedCase.status,'FAIL');
  assert.equal(protectedCase.plan.state,'BLOCKED');
  if (process.argv.includes('--json')) witnesses.push({good,fault,recovered,protectedCase});
  else {
    console.log(describe(fault));
    console.log(pcb.title+' | '+[good.status,fault.status,recovered.status,protectedCase.plan.state].join(' → '));
  }
}
if (process.argv.includes('--json')) console.log(JSON.stringify(witnesses,null,2));
else console.log('PASS | '+(4*boards.length)+' board/cable checks | no project edits');
