import { pinName } from './eda.mjs';
import { csvLine } from './spec.mjs';
import { SIDE_LABEL } from './routes.mjs';
import { CHANGE_LABELS } from './diff.mjs';

export function escapeText(x) {
  return String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
export const STATUS_TEXT={PASS:'符合',FAIL:'不符',REVIEW:'待核',ERROR:'输入错误'};
export function evidenceCSV(report) {
  const h=['wire','status','kind','intent_line','cable_line'];
  for(const k of ['left','right'])for(const field of ['plug','plug_net','plug_lines','expected','target_net','target_lines',
    'actually_reached','bridge','gpio','function_wanted','function_observed','ioc_line'])h.push(k+'_'+field);
  h.push('issues','overall_status','global_issues');
  const lines=[csvLine(h)];
  for(const r of report.rows) {
    const row=[r.wire,r.status,r.kind,r.intentLine,r.cableLine];
    for(const e of [r.left,r.right]) {
      row.push(pinName(e.actual),e.actual.net,e.actual.lines.join('/'),pinName(e.expected),e.expected.net,e.expected.lines.join('/'),
        e.reached.map(pinName).join(' '),e.via.map(b=>pinName(b.from)+' > '+pinName(b.to)).join(' '),
        e.firmware?.gpio,e.firmware?.expected,e.firmware?.actual,e.firmware?.line);
    }
    const issues=list=>list.map(x=>x.side+' '+x.code+' '+x.message).join(' | ');
    lines.push(csvLine([...row,issues(r.issues),report.status,issues(report.globalIssues)]));
  }
  return '\uFEFF'+lines.join('\r\n')+'\r\n';
}

export function standalone(report) {
  const e=escapeText, c=report.count;
  const badge=t=>'<strong class="'+t+'">'+e(STATUS_TEXT[t])+'</strong>';
  const notes=l=>l.map(x=>'<div class="note">'+e(SIDE_LABEL[x.side]||'线束')+' · '+e(x.code)+'　'+e(x.message)+'</div>').join('');
  const end=q=>{
    const fw=q.firmware;
    const pin=p=>'<b>'+e(pinName(p))+'</b> '+e(p.net||'—')+' <small>L'+e(p.lines.join('/')||'—')+'</small>';
    return pin(q.actual)+'<br>目标 '+pin(q.expected)+'<br>可达 '+e(q.reached.map(pinName).join('、')||'未确认')+
      (q.via.length?'<br>跨经 '+q.via.map(p=>pin(p.from)+' → '+pin(p.to)).join(' / '):'')+
      (fw?'<br>'+e(fw.gpio||'未映射')+'　'+e(fw.actual||'未知')+' <small>目标 '+e(fw.expected)+' · '+e(fw.ioc)+' L'+e(fw.line||'—')+'</small>':'');
  };
  const files=l=>l.map(f=>'<tr><td>'+e(f.path)+'</td><td>'+f.bytes+'</td><td><code>'+f.sha256+'</code></td></tr>').join('');
  const comp=report.comparison;
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;;style-src &#39;unsafe-inline&#39;">'+
    '<title>PinWeave · '+e(report.title)+'</title><style>'+
    '*{box-sizing:border-box}body{max-width:1150px;margin:32px auto;padding:0 22px;color:#12283b;font:14px/1.65 system-ui,Microsoft Yahei,sans-serif}'+
    'header{display:flex;align-items:center;justify-content:space-between;color:#195b58;border-bottom:3px solid #1f887d;padding-bottom:10px;font-weight:700}'+
    'h1{font-size:25px;margin-bottom:6px}h2{font-size:18px;margin:26px 0 8px}small,footer{color:#546b7d}b,code{font-family:Consolas,monospace}code{font-size:11px;word-break:break-all}'+
    'table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:left;padding:10px 8px;vertical-align:top;border-bottom:1px solid #cfdde0;overflow-wrap:anywhere}th{background:#edf3f5}tr{break-inside:avoid}'+
    'strong{display:inline-block;padding:2px 8px;color:#115b51;background:#dcf5ed;border-radius:4px}.FAIL,.note{color:#973023;background:#fff0eb}.REVIEW{color:#874c00;background:#fff2cf}.note{margin:3px 0;padding:3px 7px;border-radius:4px}footer{margin:26px 0;border-top:1px solid #ddd;padding-top:12px}'+
    '@media print{body{margin:0;padding:0;font-size:10pt}table{font-size:9pt}h2{break-after:avoid}thead{display:table-header-group}@page{size:A4 landscape;margin:12mm}}'+
    '@media(max-width:650px){body{padding:0 12px}table{font-size:11px;table-layout:fixed}th,td{padding:5px 3px}}'+
    '</style></head><body><header><span>PinWeave　/　针脚核对报告</span><span>'+e(report.status)+'</span></header>'+
    '<h1>'+e(report.title)+'</h1>'+badge(report.status)+'　共 '+report.rows.length+' 路，'+c.PASS+' 符合，'+c.FAIL+' 不符，'+c.REVIEW+' 待核'+
    notes(report.globalIssues)+'<p>左端 '+e(report.boards.left.file)+'　｜　右端 '+e(report.boards.right.file)+'<br>设计约定 '+e(report.intent)+'　｜　线束清单 '+e(report.cable)+'　｜　L 为输入文件行号。</p>'+
    '<h2>逐线证据</h2><table><thead><tr><th>线号 / 状态</th><th>左端</th><th>右端</th><th>诊断</th></tr></thead><tbody>'+
    report.rows.map(r=>'<tr><td><b>'+e(r.wire)+'</b> '+badge(r.status)+'<br><small>约定 L'+r.intentLine+' / 线表 L'+(r.cableLine||'—')+'</small></td><td>'+end(r.left)+'</td><td>'+end(r.right)+'</td><td>'+(notes(r.issues)||'符合该线约定')+'</td></tr>').join('')+
    '</tbody></table><h2>线束换位评估</h2>'+e(report.plan.state)+' · '+e(report.plan.reason)+
    (report.plan.changes||[]).map(x=>'<div>'+e(x.wire)+'　'+e(SIDE_LABEL[x.side])+' '+e(x.from)+' → '+e(x.to)+'</div>').join('')+
    (report.plan.verified?'<p>候选表内存复核 '+e(report.plan.verified)+'，当前输入结论仍为 '+e(report.status)+'。请独立核实实际针号和连接器视角。</p>':'')+
    (comp?'<h2>基线 · '+e(comp.title)+'</h2>'+(comp.scopeChanged?'<p>约定范围已变更。</p>':'')+
      (comp.deltas.map(d=>'<p><b>'+e(d.wire)+'</b>　'+d.changes.map(x=>e(SIDE_LABEL[x.side]||'线束')+' '+e(CHANGE_LABELS[x.type])+' '+e(JSON.stringify(x.before))+' → '+e(JSON.stringify(x.after))).join(' / ')+'</p>').join('')||'未检出逐线差异'):'')+
    '<h2>输入快照</h2><table><thead><tr><th>路径</th><th>字节</th><th>SHA-256</th></tr></thead><tbody>'+files(report.files)+'</tbody></table>'+
    (comp?'<h2>基线快照</h2><table>'+files(comp.files)+'</table>':'')+
    '<footer>'+e(report.limits)+'<br>PinWeave　·　#嘉立创EDA AI生态热身赛</footer></body></html>';
}
