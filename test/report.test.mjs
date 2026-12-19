import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {localSnapshot} from '../lib/local.mjs';
import {audit} from '../lib/audit.mjs';
import {standalone,evidenceCSV} from '../lib/report.mjs';
import {loom} from '../web/diagram.mjs';
async function sample() {
  const {io,file}=await localSnapshot(fileURLToPath(new URL('../examples/swap.json',import.meta.url)));
  return audit(io,file);
}
test('untrusted display text cannot create HTML nodes or worksheet formulas',async()=>{
  const report=await sample();
  const test='</title><script>window.x=1</script>';
  report.title=test;
  report.rows[1].wire='=bad';
  report.rows[1].left.actual.net='<svg/onload=x>';
  const html=standalone(report);
  assert(!html.includes('<script>')&&!html.includes('<svg/onload='));
  assert(html.includes('&lt;script&gt;')&&html.includes(report.files[0].sha256));
  assert(evidenceCSV(report).includes("'=bad,"));
  assert(!loom(report,1).includes('<svg/onload='));
});
test('drawing preserves all wire targets; no missing data hidden by table export',async()=>{
  const report=await sample();
  for(const mode of [true,false]) {
    const svg=loom(report,1,mode);
    assert.equal((svg.match(/role="button"/g)||[]).length,6);
    assert(svg.includes('aria-label="TX J1.2 到 J2.2 不符"'));
  }
  assert.equal(evidenceCSV(report).trimEnd().split('\r\n').length,7);
  assert(standalone(report).includes('左端 · ROUTE'));
});
