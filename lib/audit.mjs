import { order, bytes, sha256 } from './io.mjs';
import { pinName } from './eda.mjs';
import { readSpec, SIDES, HEADERS, csvLine } from './spec.mjs';
import { prepareSide, evaluateEnd, finding, verdict } from './routes.mjs';
import { candidate } from './matching.mjs';

function checkCoverage(ctx,wireRows,problems) {
  const {inputs,side,config}=ctx, used=new Map();
  for (const row of wireRows) {
    const n=row[side+'_pin'];
    if (!n) continue;
    if (used.has(n)) problems.push(finding('FAIL','DUPLICATE_PIN',side,config.connector+'.'+n+' 被 '+used.get(n)+' 和 '+row.wire+' 重复占用'));
    else used.set(n,row.wire);
  }
  const missing=inputs.filter(p=>!used.has(p.pin)).map(p=>p.pin);
  if (missing.length) problems.push(finding('REVIEW','UNCOVERED',side,config.connector+' 未覆盖针号 '+missing.join('、')));
}

function review(data,contexts,wireRows,baseIssues) {
  const globalIssues=baseIssues.slice();
  const byId=new Map(wireRows.map(w=>[w.wire,w]));
  for (const w of wireRows) if (!data.intent.byId.has(w.wire))
    globalIssues.push(finding('FAIL','EXTRA_WIRE','cable','线束含未定义的导线 '+w.wire));
  for (const k of SIDES) checkCoverage(contexts[k],wireRows,globalIssues);
  const rows=data.intent.rows.map(intent=>{
    const id=intent.wire, w=byId.get(id), issues=[];
    if (!w) issues.push(finding('FAIL','MISSING_WIRE','cable','线束表缺少 '+id));
    const row={wire:id,kind:intent.kind,intentLine:intent.line,cableLine:w?.line??null,issues};
    for (const k of SIDES) row[k]=evaluateEnd(contexts[k],intent,w,issues);
    return row;
  });
  // Partition each board independently. Similar labels on the two boards never form edges.
  for (const k of SIDES) {
    const ctx=contexts[k], groups=new Map();
    for (const row of rows) {
      const p=row[k].expected;
      if (p.issue) continue;
      const key=[...ctx.paths(p.net).keys()].sort(order)[0];
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(row);
    }
    for (const g of groups.values()) {
      if (g.length<2) continue;
      const kinds=new Set(g.map(r=>r.kind));
      if (kinds.size>1 || kinds.has('signal')) for (const row of g)
        row.issues.push(finding('FAIL','SHARED_DOMAIN',k,'不同用途共用同一路径 '+g.map(x=>x.wire).join('、')));
    }
    for (const row of rows) {
      const end=row[k];
      if (end.actual.issue) continue;
      const domain=ctx.paths(end.actual.net);
      const other=rows.filter(r=>r!==row && !r[k].expected.issue && domain.has(r[k].expected.net));
      end.alsoReaches=other.map(r=>r.wire);
      if (other.some(r=>r.kind!==row.kind && (r.kind!=='signal' || row.kind!=='signal')))
        row.issues.push(finding('FAIL','RAIL_CROSS',k,'线束落到不同用途的端点 '+end.alsoReaches.join('、')));
    }
  }
  const count={PASS:0,FAIL:0,REVIEW:0};
  for (const row of rows) { row.status=verdict(row.issues);count[row.status]++; }
  const status=verdict([...globalIssues,...rows.flatMap(r=>r.issues)]);
  return {status,count,rows,globalIssues};
}

export function plainCable(rows) {
  return [HEADERS.cable.join(','),...rows.map(r=>csvLine([r.wire,r.left_pin,r.right_pin]))].join('\n')+'\n';
}
export async function audit(io,path) {
  const data=await readSpec(io,path), {spec,intent,cable}=data;
  const baseIssues=[], ctx={}, boards={};
  for (const k of SIDES) {
    const side=await prepareSide(io,path,spec[k],k,baseIssues);
    ctx[k]=side;
    const part=side.board.refs.get(spec[k].connector);
    boards[k]={...side.board.meta,connector:spec[k].connector,device:part?.device||'',footprint:part?.footprint||'',
      pins:side.inputs,bridges:spec[k].bridges||[]};
    if (side.firmware && !intent.rows.some(r=>r[k+'_signal']))
      baseIssues.push(finding('REVIEW','UNUSED_FW',k,'指定了固件，但没有声明需核验的信号'));
  }
  const result=review(data,ctx,cable.rows,baseIssues);
  let plan=candidate(result.rows,result.globalIssues);
  if (plan.state==='UNIQUE') {
    const rerun=review(data,ctx,plan.proposal,baseIssues);
    const unsafe=plan.proposal.some(r=>[r.wire,r.left_pin,r.right_pin].some(v=>/^[=+\-@＝＋－＠]/u.test(v)));
    if (rerun.status!=='PASS'||unsafe)
      plan={state:'BLOCKED',reason:unsafe?'端子或导线编号在电子表格中存在歧义':'候选表复核未通过'};
    else Object.assign(plan,{verified:rerun.status,sha256:await sha256(bytes(plainCable(plan.proposal)))});
  }
  return {format:'pinweave-report/1',title:spec.title,source:path,intent:intent.path,cable:cable.path,
    ...result,boards,plan,files:io.files(),limits:'仅核对声明的端点、板内网络、显式跨接、线束表及指定的固件信号。未验证真实导通、焊接、器件电气特性或程序执行。'};
}

export function describe(report) {
  const c=report.count;
  const out=[report.status+' | '+report.title+' | PASS '+c.PASS+'  FAIL '+c.FAIL+'  REVIEW '+c.REVIEW];
  for (const g of report.globalIssues) out.push('  '+g.code+' · '+g.side+' · '+g.message);
  for (const row of report.rows) {
    const a=row.left,b=row.right;
    const edge=q=>q.actual.issue||q.expected.issue?' ? ':q.candidates.includes(q.actual.pin)?' ↔ ':' × ';
    out.push(row.status+' '+row.wire+'  '+pinName(a.expected)+edge(a)+pinName(a.actual)+'  ──  '+pinName(b.actual)+edge(b)+pinName(b.expected));
    for (const it of row.issues) out.push('  '+it.code+' · '+it.side+' · '+it.message);
  }
  out.push(report.plan.state+' · '+report.plan.reason);
  for (const change of report.plan.changes||[]) out.push('  '+change.wire+' '+change.side+' '+change.from+' → '+change.to);
  return out.join('\n');
}
