#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { localSnapshot } from './lib/local.mjs';
import { listBoards, loadBoard, trace, pinName } from './lib/eda.mjs';
import { DataError, need, order } from './lib/io.mjs';
import { audit, describe, plainCable } from './lib/audit.mjs';
import { standalone, evidenceCSV } from './lib/report.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { compareConnector, compareReports, showDiff, CHANGE_LABELS } from './lib/diff.mjs';

const usage=[
  'PinWeave · 嘉立创 EDA 改板针脚核对',
  'node pinweave.mjs inspect <工程.eprj3> [--pcb 板名] [--json]',
  'node pinweave.mjs trace <工程.eprj3> --from H1 [--to U1] [--pcb PCB1] [--json]',
  'node pinweave.mjs diff <旧.eprj3> <新.eprj3> --from J1 [--old-pcb 旧板] [--pcb 新板] [--to 新位号] [--json]',
  'node pinweave.mjs check <case.json> [--baseline 旧版.json] [--out 新目录] [--json]',
  '读取完整文件夹中的索引及 PCB 快照，不连接编辑器。多张板请指定 --pcb。',
].join('\n');

async function main() {
  const {values:v,positionals:args}=parseArgs({allowPositionals:true,options:{
    pcb:{type:'string'},from:{type:'string'},to:{type:'string'},
    'old-pcb':{type:'string'},baseline:{type:'string'},out:{type:'string'},
    json:{type:'boolean'},help:{type:'boolean',short:'h'}
  }});
  if (v.help || args.length===0) { console.log(usage);return; }
  const [cmd,input]=args;
  need(['inspect','trace','check','diff'].includes(cmd)&&args.length===(cmd==='diff'?3:2),'USAGE',usage);
  need((cmd==='check'||(!v.baseline&&!v.out)) && (cmd==='diff'||!v['old-pcb']),'USAGE',usage);
  const {io,file}=await localSnapshot(input);
  if (cmd==='diff') {
    need(v.from,'USAGE','diff 需要 --from 原位号');
    const next=await localSnapshot(args[2]);
    const a=await loadBoard(io,file,v['old-pcb']);
    const b=await loadBoard(next.io,next.file,v.pcb);
    const delta=compareConnector(a,b,v.from,v.to||v.from);
    delta.files={before:io.files(),after:next.io.files()};
    console.log(v.json?JSON.stringify(delta,null,2):showDiff(delta));
    process.exitCode=delta.status==='CHANGED'?1:delta.status==='REVIEW'?2:0;
    return;
  }
  if (cmd==='check') {
    need(!v.pcb && !v.from && !v.to && /\.json$/i.test(file),'USAGE',usage);
    const report=await audit(io,file);
    const lines=[describe(report)];
    if(v.baseline) {
      const old=await localSnapshot(v.baseline);
      report.comparison=compareReports(await audit(old.io,old.file),report);
      lines.push('相对 '+report.comparison.title+' 变化 '+report.comparison.deltas.length+' 路');
      for(const d of report.comparison.deltas) lines.push('  '+d.wire+' · '+
        [...new Set(d.changes.map(x=>CHANGE_LABELS[x.type]))].join(' / '));
      if(report.comparison.scopeChanged)lines.push('注意：目标范围已变更，不宜直接对比分数。');
    }
    if(v.out) {
      const output=path.resolve(v.out);
      await fs.mkdir(path.dirname(output),{recursive:true});
      try { await fs.mkdir(output); }
      catch { throw new DataError('OUTPUT','需要新的可写目录，不覆盖任何已有报告'); }
      const write=(file,data)=>fs.writeFile(path.join(output,file),data,{flag:'wx'});
      await write('report.json',JSON.stringify(report,null,2)+'\n');
      await write('evidence.csv',evidenceCSV(report));
      await write('report.html',standalone(report));
      if(report.plan.state==='UNIQUE') await write('candidate.csv',plainCable(report.plan.proposal));
      lines.push('导出到 '+v.out);
    }
    console.log(v.json?JSON.stringify(report,null,2):lines.join('\n'));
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
