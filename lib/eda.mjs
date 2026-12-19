import { need, readJSON, token, object, safeName, sibling, order } from './io.mjs';

export async function listBoards(io,index) {
  need(/\.eprj3$/i.test(index),'NOT_EPRJ3','请选文件夹工程的 .eprj3 索引');
  const data=await io.json(index), table=data?.profile?.pcbs;
  need(object(table) && (!data.format || data.format==='folder'),'NO_PROFILE',index+' 缺少 profile.pcbs 文件夹工程索引');
  const seen=new Set();
  const boards=Object.entries(table).map(([uuid,meta])=>{
    token(uuid,'PCB UUID');
    need(object(meta) && (!meta.uuid || meta.uuid===uuid),'INDEX_UUID','索引中的 PCB UUID 不一致');
    const title=token(meta.title,'PCB 标题');
    need(!title.includes('/') && !seen.has(title.toLowerCase()),'DUPLICATE_PCB','PCB 文件名重复或无效 '+title);
    seen.add(title.toLowerCase());
    return {uuid,title,board:meta.board||'',file:sibling(index,'pcb/'+safeName(title)+'.epcb2')};
  });
  need(boards.length,'NO_PCB',index+' 未登记 PCB');
  return boards.sort((a,b)=>order(a.title,b.title));
}
export async function loadBoard(io,index,selector) {
  const options=await listBoards(io,index);
  const matches=options.filter(b=>selector==null || selector===b.title || selector===b.uuid);
  need(matches.length===1,'SELECT_PCB','请明确选择一张 PCB，可选 '+options.map(b=>b.title).join('、'));
  const meta=matches[0];
  return parseBoard(await io.text(meta.file),{...meta,index});
}

// Record delimiter is outside the JSON object. A quoted value can itself contain ||.
function splitAt(line) {
  let at=line.indexOf('||');
  if (at<0) return -1;
  if (line[at-1]==='}' && !line.slice(0,at).includes('}||')) {
    try { JSON.parse(line.slice(0,at)); return at; } catch { /* continue */ }
  }
  let quoted=false;
  for (let i=0;i<line.length;i++) {
    const c=line[i];
    if (c==='"') quoted=!quoted;
    else if (quoted && c==='\\') i++;
    else if (!quoted && c==='|' && line[i+1]==='|') return i;
  }
  return -1;
}

export function parseBoard(text,meta) {
  const active=new Map();
  let section='',header=null,docCount=0,lines=0,pcbLine=0;
  // Do not merge the SYMBOL, FOOTPRINT or DEVICE documents embedded in the same file.
  for (const raw of text.split('\n')) {
    const n=++lines, line=raw.trim(), where=meta.file+':'+n;
    if (!line) continue;
    const sep=splitAt(line);
    need(sep>0,'BAD_RECORD',where+' 缺少记录分隔符');
    const head=readJSON(line.slice(0,sep),where), t=head?.type;
    need(typeof t==='string','BAD_RECORD',where+' 无记录类型');
    const tail=line.slice(sep+2,line.endsWith('|')?-1:undefined);
    if (t==='DOCHEAD') {
      const doc=readJSON(tail,where);
      section=token(doc?.docType,where+' 文档类型');
      docCount++;
      if (section==='PCB') {
        need(!header,'MULTIPLE_PCB',where+' 出现第二个 PCB 文档');
        need(doc.uuid===meta.uuid,'PCB_UUID',where+' 文档 UUID 与工程索引不符');
        header=doc; pcbLine=n;
      }
      continue;
    }
    if (section!=='PCB' || !['COMPONENT','ATTR','PAD_NET','NET','META'].includes(t)) continue;
    const id=token(head.id,where+' 记录 ID'), key=t+'\0'+id;
    const ticket=head.ticket ?? 0, prev=active.get(key);
    need(Number.isSafeInteger(ticket) && ticket>=0,'BAD_TICKET',where+' 无效票号');
    if (prev && prev.ticket>ticket) continue;
    need(!prev || prev.ticket!==ticket,'DUPLICATE_ID',where+' 同票号存在重复记录 '+id);
    // Empty bodies are deletion records. Never revive an older assignment.
    const data=tail.trim()==='' ? null : readJSON(tail,where);
    need(data===null || object(data),'BAD_BODY',where+' 不是受支持的记录对象');
    active.set(key,{t,id,ticket,n,data});
  }
  need(header,'NO_PCB_DOC',meta.file+' 无 PCB 文档头');
  const parts=new Map(),attrs=new Map(),assignments=[],netNames=new Set();
  for (const {t,id,n,data:d} of active.values()) {
    if (d===null) continue;
    const where=meta.file+':'+n;
    if (t==='COMPONENT') {
      parts.set(id,{id,line:n,attrs:d.attrs||{},x:d.x,y:d.y,layer:d.layerId,angle:d.angle,pads:new Map()});
    } else if (t==='ATTR' && ['Designator','Footprint','Device'].includes(d.key)) {
      const a=attrs.get(d.parentId)||new Map();
      need(!a.has(d.key) || a.get(d.key).value===d.value,'ATTR_COLLISION',where+' 同一元件属性冲突 '+d.key);
      a.set(d.key,{value:d.value,line:n}); attrs.set(d.parentId,a);
    } else if (t==='PAD_NET') {
      const key=readJSON(id,where);
      need(Array.isArray(key) && key[0]==='PAD_NET' && key.length>=3 &&
        typeof key[1]==='string' && (typeof key[2]==='string'||Number.isInteger(key[2])),
        'BAD_PAD_ID',where+' 焊盘键无法解析');
      need(typeof d.padNet==='string' || d.padNet===null,'BAD_PAD_NET',where+' padNet 缺失或格式不符');
      assignments.push({part:key[1],num:String(key[2]),anchor:key[3]??'',net:d.padNet??'',line:n});
    } else if (t==='NET') {
      const key=readJSON(id,where);
      if (Array.isArray(key) && key[0]==='NET' && key[1]) netNames.add(key[1]);
    }
  }
  const refs=new Map(), nets=new Map(),warnings=[];
  let unnamed=0,orphan=0,ambiguous=0,unconnected=0,points=0;
  for (const [id,part] of parts) {
    const info=attrs.get(id);
    const get=k=>info?.get(k)?.value ?? part.attrs[k] ?? '';
    const ref=get('Designator');
    if (typeof ref!=='string' || !ref.trim()) { unnamed++; continue; }
    need(!part.attrs.Designator || part.attrs.Designator===ref,'ATTR_COLLISION',meta.file+' 元件位号有冲突 '+ref);
    need(!refs.has(ref),'DUPLICATE_REF',meta.file+' 位号重复 '+ref);
    part.ref=ref; part.refLine=info?.get('Designator')?.line||part.line;
    part.device=get('Device'); part.footprint=get('Footprint');
    refs.set(ref,part);
  }
  for (const row of assignments) {
    const part=parts.get(row.part);
    if (!part?.ref || !row.num) { orphan++;continue; }
    let pin=part.pads.get(row.num);
    if (!pin) {
      pin={ref:part.ref,pin:row.num,net:row.net,lines:[],refLine:part.refLine,componentLine:part.line,conflict:false};
      part.pads.set(row.num,pin);
    }
    pin.lines.push(row.line);
    if (pin.net!==row.net) pin.conflict=true;
  }
  for (const p of refs.values()) for (const pin of p.pads.values()) {
    points++;
    if (pin.conflict) { ambiguous++; continue; }
    if (!pin.net) { unconnected++;continue; }
    if (!nets.has(pin.net)) nets.set(pin.net,[]);
    nets.get(pin.net).push(pin);
  }
  if (unnamed) warnings.push(unnamed+' 个元件无位号');
  if (orphan) warnings.push(orphan+' 条焊盘记录没有可引用的位号或针号');
  if (ambiguous) warnings.push(ambiguous+' 个针号存在多网冲突');
  const missing=[...nets.keys()].filter(k=>!netNames.has(k));
  if (missing.length) warnings.push(missing.length+' 个已分配网络无独立 NET 记录');
  return {meta:{...meta,editVersion:header.editVersion||'',pcbLine,docCount,parts:parts.size,refs:refs.size,
    assignments:assignments.length,points,netCount:nets.size,unconnected,ambiguous,warnings},refs,nets};
}

export const pinName=p=>p.ref+'.'+p.pin;
export function lookup(board,ref,num) {
  const part=board.refs.get(ref), pin=part?.pads.get(num);
  const issue=!part?'NO_REF':!pin?'NO_PAD':pin.conflict?'MULTI_NET':!pin.net?'EMPTY_NET':null;
  return {ref,pin:num,net:pin?.net??'',lines:pin?.lines??[],refLine:part?.refLine??null,issue};
}
export function trace(board,from,to) {
  const part=board.refs.get(from);
  need(part,'NO_REF','找不到起点位号 '+from);
  if (to) need(board.refs.has(to) && to!==from,'NO_TARGET','请选择另一个存在的目标位号 '+to);
  return [...part.pads.keys()].sort(order).map(num=>{
    const start=lookup(board,from,num);
    const peers=start.issue ? [] : (board.nets.get(start.net)||[])
      .filter(p=>p.ref!==from && (!to || p.ref===to)).map(p=>lookup(board,p.ref,p.pin));
    peers.sort((a,b)=>order(pinName(a),pinName(b)));
    return {start,peers};
  });
}
