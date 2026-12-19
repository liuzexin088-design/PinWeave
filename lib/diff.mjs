import { order, need } from './io.mjs';
import { pinName, lookup } from './eda.mjs';
import { SIDES } from './spec.mjs';

// Compare endpoint sets, never opaque object IDs. All pad numbers stay as strings.
function describePins(board,ref) {
  const part=board.refs.get(ref);
  const points=new Map();
  if (!part) return points;
  for (const pin of part.pads.keys()) {
    const record=lookup(board,ref,pin);
    const members=record.issue?[]:(board.nets.get(record.net)||[])
      .filter(x=>x.ref!==ref || x.pin!==pin)
      .map(x=>({name:pinName(x),lines:x.lines})).sort((a,b)=>order(a.name,b.name));
    const signature=JSON.stringify(members.map(x=>x.name));
    points.set(pin,{...record,members,signature});
  }
  return points;
}
export function compareConnector(a,b,ref,nextRef=ref) {
  const before=describePins(a,ref), after=describePins(b,nextRef);
  need(before.size||after.size,'NO_REF','两版都找不到分配有针脚的连接器 '+ref);
  const pins=[...new Set([...before.keys(),...after.keys()])].sort(order);
  const first=a.refs.get(ref),last=b.refs.get(nextRef);
  const identityChanged=!!first && !!last && (first.device!==last.device || first.footprint!==last.footprint);
  const count={SAME:0,RENAMED:0,CHANGED:0,ADDED:0,REMOVED:0,REVIEW:0};
  const rows=pins.map(pin=>{
    const old=before.get(pin),now=after.get(pin);
    const status=!old?'ADDED':!now?'REMOVED':old.issue||now.issue||!old.members.length||!now.members.length?
      'REVIEW':old.signature!==now.signature?'CHANGED':old.net!==now.net?'RENAMED':'SAME';
    const movedTo=status==='CHANGED'||status==='REMOVED' ?
      [...after.values()].filter(p=>old && old.members.length && p.signature===old.signature && p.pin!==pin).map(p=>p.pin):[];
    count[status]++;
    return {pin,status,old:old||null,now:now||null,movedTo};
  });
  const status=identityChanged||count.CHANGED||count.ADDED||count.REMOVED?'CHANGED':
    count.REVIEW?'REVIEW':count.RENAMED?'RENAMED':'SAME';
  return {format:'pinweave-connector/1',ref,nextRef,status,identityChanged,before:a.meta,after:b.meta,count,rows};
}
export function showDiff(d) {
  const out=[d.status+' | '+d.ref+' → '+d.nextRef+' | '+d.before.title+' → '+d.after.title];
  if(d.identityChanged)out.push('连接器 Device 或 Footprint 标识已变化，请核对料号和装配方向。');
  for (const row of d.rows) {
    const summary=p=>!p?'—':(p.issue||p.net)+' ['+p.members.map(m=>m.name).join(' ')+']';
    out.push(row.status+' #'+row.pin+'  '+summary(row.old)+' → '+summary(row.now)+
      (row.movedTo.length?'  旧端点集合现见于 #'+row.movedTo.join(' / #'):''));
  }
  return out.join('\n');
}

export const CHANGE_LABELS={
  INTENT:'目标变更',CABLE:'线束变更',ENDPOINT:'可达焊盘变化',NAME:'网名变化',
  DEVICE:'器件标识变化',FW:'固件或映射变化',BRIDGE:'跨接路径变化',
  STATUS:'判定变化',ADDED:'新增线号',REMOVED:'删除线号',EVIDENCE:'证据变化'
};
const different=(a,b)=>JSON.stringify(a)!==JSON.stringify(b);
const fwView=f=>f?[f.expected,f.gpio,f.actual,f.checks?.map(c=>[c.key,c.actual,c.expected])]:null;
const viaView=v=>v.map(h=>[pinName(h.from),pinName(h.to)]);
export function compareReports(old,now) {
  const prior=new Map(old.rows.map(r=>[r.wire,r]));
  const next=new Map(now.rows.map(r=>[r.wire,r]));
  const deltas=[];
  for (const id of new Set([...prior.keys(),...next.keys()])) {
    const a=prior.get(id),b=next.get(id),changes=[];
    const add=(type,side,before,after)=>changes.push({type,side,before,after});
    if (!a||!b) add(!a?'ADDED':'REMOVED','cable',a?.wire??null,b?.wire??null);
    else {
      if (a.kind!==b.kind) add('INTENT','cable',a.kind,b.kind);
      for (const k of SIDES) {
        const x=a[k],y=b[k];
        const check=(type,p,q)=>{if(different(p,q))add(type,k,p,q);};
        check('INTENT',[pinName(x.expected),x.lock,x.firmware?.expected],[pinName(y.expected),y.lock,y.firmware?.expected]);
        check('DEVICE',[old.boards[k].device,old.boards[k].footprint,x.expectedDevice,x.expectedFootprint],
          [now.boards[k].device,now.boards[k].footprint,y.expectedDevice,y.expectedFootprint]);
        check('CABLE',pinName(x.actual),pinName(y.actual));
        check('ENDPOINT',x.reached.map(pinName),y.reached.map(pinName));
        check('EVIDENCE',[x.actual.issue,x.expected.issue],[y.actual.issue,y.expected.issue]);
        check('BRIDGE',viaView(x.via),viaView(y.via));
        check('NAME',[x.actual.net,x.expected.net],[y.actual.net,y.expected.net]);
        check('FW',fwView(x.firmware),fwView(y.firmware));
      }
      if(a.status!==b.status)add('STATUS','cable',a.status,b.status);
    }
    if(changes.length)deltas.push({wire:id,changes,renameOnly:changes.every(c=>c.type==='NAME')});
  }
  return {title:old.title,source:old.source,status:old.status,files:old.files,deltas,
    scopeChanged:deltas.some(d=>d.changes.some(c=>['INTENT','ADDED','REMOVED'].includes(c.type)))};
}
