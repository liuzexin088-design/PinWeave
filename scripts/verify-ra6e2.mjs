// Read-only integration test. Supply a local copy from the commit documented below.
import assert from 'node:assert/strict';
import { localSnapshot } from '../lib/local.mjs';
import { listBoards,loadBoard,trace } from '../lib/eda.mjs';

const project=process.argv[2];
if(!project) throw Error('node scripts/verify-ra6e2.mjs <路径>/RA6E2.eprj3');
const {io,file}=await localSnapshot(project);
const checks={
  PCB1:['6b115e6b10ff2d6b0508b108bd6fa189b7a0143444cbf2a65760c7d41002a84f',5650,5807],
  PCB1_1:['0d59ae45be25e6246257ae5cf0502b7adf1e5f06e24a8183c4fe8f1c22ef4f4f',5364,5521],
  PCB2:['b397d46b568a09f6f320fa3c85cfc04f8d581157b8225bfb5b79c50cb2985ba3',2809,2963],
  PCB3:['1acde2f870ec1f1be935b5ffb0c300b817afe290c08bf26c2451dc982a90ec7f',3045,2849]
};
const options=await listBoards(io,file);
assert.equal(io.files()[0].sha256,'a4b1f839d15161699fb45189b556bd2dc7ce4ab0a65726cb2833e0cefaf7222a',
  '索引摘要不同，请使用指定提交的原始字节并保留 LF 换行');
assert.deepEqual(options.map(o=>o.title),Object.keys(checks));
await assert.rejects(loadBoard(io,file),{code:'SELECT_PCB'});
for (const {title} of options) {
  const board=await loadBoard(io,file,title);
  const [sha,start,end]=checks[title];
  assert.equal(io.files().find(f=>f.path===board.meta.file).sha256,sha);
  const m=board.meta;
  assert.deepEqual([m.parts,m.refs,m.assignments,m.points,m.netCount,m.ambiguous],[35,35,175,173,46,0]);
  const rows=trace(board,'H1','U1');
  assert.deepEqual(rows.map(r=>r.start.net),['GND','SWCLK','SWDIO','3V3']);
  assert.deepEqual(rows.map(r=>r.peers.length),[6,1,1,5]);
  for (const i of [0,1]) {
    const {start:s,peers:[p]}=rows[1+i];
    assert.deepEqual([s.pin,s.lines,p.pin,p.lines],[String(i+2),[start+i],String(i+24),[end+i]]);
  }
  console.log('PASS',title,m.assignments,'PAD_NET | SWCLK H1.2@'+start+' -> U1.24@'+end+' | SWDIO H1.3@'+(start+1)+' -> U1.25@'+(end+1));
}
console.log('PASS 4/4 | easyeda/easyeda-viewer 6afb7258e8e46bd636240e8113a48a883f9488f8');
