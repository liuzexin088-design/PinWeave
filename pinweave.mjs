#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { localSnapshot } from './lib/local.mjs';
import { listBoards, loadBoard, trace, pinName } from './lib/eda.mjs';
import { DataError, need, order } from './lib/io.mjs';
import { audit, describe } from './lib/audit.mjs';

const usage=[
  'PinWeave · 嘉立创 EDA 改板针脚核对',
  'node pinweave.mjs inspect <工程.eprj3> [--pcb 板名] [--json]',
  'node pinweave.mjs trace <工程.eprj3> --from H1 [--to U1] [--pcb PCB1] [--json]',
  'node pinweave.mjs check <case.json> [--json]',
  '读取完整文件夹中的索引及 PCB 快照，不连接编辑器。多张板请指定 --pcb。',
].join('\n');

async function main() {
  const {values:v,positionals:args}=parseArgs({allowPositionals:true,options:{
    pcb:{type:'string'},from:{type:'string'},to:{type:'string'},
    json:{type:'boolean'},help:{type:'boolean',short:'h'}
  }});
  if (v.help || args.length===0) { console.log(usage);return; }
  const [cmd,input]=args;
  need(['inspect','trace','check'].includes(cmd)&&args.length===2,'USAGE',usage);
  const {io,file}=await localSnapshot(input);
  if (cmd==='check') {
    need(!v.pcb && !v.from && !v.to && /\.json$/i.test(file),'USAGE',usage);
    const report=await audit(io,file);
    console.log(v.json?JSON.stringify(report,null,2):describe(report));
    process.exitCode={PASS:0,FAIL:1,REVIEW:2}[report.status];
    return;
  }
  const boards=await listBoards(io,file);
  let result={boards}, lines=[];
  if (cmd==='inspect' && boards.length>1 && !v.pcb) {
    lines=boards.map(b=>b.title+'  '+b.uuid+'  '+b.file);
  } else {
    const board=await loadBoard(io,file,v.pcb), m=board.meta;
    const refs=[...board.refs.keys()].sort(order);
    result={board:m,refs};
    lines.push(m.title+' · '+m.parts+' 个器件 · '+m.assignments+' 条焊盘记录 · '+m.netCount+' 个非空网络');
    if (cmd==='trace') {
      need(v.from,'USAGE','trace 需要 --from 起点位号');
      result.routes=trace(board,v.from,v.to);
      for (const {start:s,peers} of result.routes)
        lines.push(pinName(s)+' @'+s.lines+'  '+(s.issue||s.net)+'  →  '+
          (peers.map(p=>pinName(p)+' @'+p.lines).join(', ')||'未找到同网目标'));
    } else lines.push(refs.join(' '));
    lines.push(...m.warnings.map(w=>'注意 '+w));
  }
  result.files=io.files();
  console.log(v.json?JSON.stringify(result,null,2):lines.join('\n'));
}
main().catch(e=>{
  const message=e instanceof DataError || e.code?.startsWith('ERR_PARSE_ARGS') ? e.message : '输入目录或运行环境异常 '+(e.code||e.name);
  if (process.argv.includes('--json')) console.log(JSON.stringify({status:'ERROR',code:e.code||'INPUT',message}));
  else console.error('['+(e.code||'INPUT')+'] '+message);
  process.exitCode=2;
});
