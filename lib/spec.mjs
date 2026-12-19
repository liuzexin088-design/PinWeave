import { need, token, object, sibling, safeName } from './io.mjs';

export const HEADERS={
  intent:['wire','kind','left_endpoint','right_endpoint','left_signal','right_signal','lock_left','lock_right'],
  cable:['wire','left_pin','right_pin'],
  map:['pad','gpio']
};

// Narrow CSV dialect: UTF-8, one physical line per record. Columns can be reordered.
export function parseTable(text,path,fields) {
  const rows=[];
  let header;
  for (const [idx,raw] of text.replace(/^\uFEFF/,'').split(/\r?\n/).entries()) {
    if (!raw.trim()) continue;
    const line=idx+1, at=path+':'+line, cells=[];
    let k=0;
    do {
      let value='';
      if (raw[k]==='"') {
        k++;
        let closed=false;
        while (k<raw.length) {
          const c=raw[k++];
          if (c!=='"') value+=c;
          else if (raw[k]==='"') { k++; value+='"'; }
          else {closed=true;break;}
        }
        need(closed && (k===raw.length||raw[k]===','),'CSV_QUOTE',at+' 引号不闭合或含多行字段');
      } else {
        while(k<raw.length && raw[k]!==',') value+=raw[k++];
        need(!value.includes('"'),'CSV_QUOTE',at+' 未转义的引号');
      }
      cells.push(value.trim()); k++;
    } while(k<=raw.length);
    if (!header) {
      need(cells.length===fields.length && fields.every(k=>cells.includes(k)),'CSV_HEADER',path+' 需要列 '+fields.join(','));
      header=cells;
    } else {
      need(cells.length===header.length,'CSV_WIDTH',at+' 列数不正确');
      for (const cell of cells) if (cell) token(cell,at);
      rows.push({line,...Object.fromEntries(header.map((h,i)=>[h,cells[i]]))});
    }
  }
  need(rows.length && rows.length<=512,'CSV_SIZE',path+' 应有 1 到 512 行数据');
  return rows;
}
export function csvLine(items) {
  return items.map(x=>{
    const v=String(x??'');
    // Neutralize spreadsheet formulas, including whitespace-prefixed formulas.
    const safe=/^[\s\uFEFF]*[=+\-@＝＋－＠]/u.test(v) || /^[\t\r\n]/.test(v) ? "'"+v : v;
    return /[",\r\n]/.test(safe) ? '"'+safe.replaceAll('"','""')+'"' : safe;
  }).join(',');
}
export function onlyKeys(obj,allowed,where) {
  need(object(obj),'BAD_OBJECT',where+' 应为对象');
  for (const k of Object.keys(obj)) need(allowed.includes(k),'UNKNOWN_FIELD',where+' 含未知字段 '+k);
}
export function endpoint(s,where) {
  const at=token(s,where).lastIndexOf('.');
  need(at>0 && at<s.length-1,'BAD_ENDPOINT',where+' 端点应为 位号.焊盘号');
  return {ref:s.slice(0,at),pin:s.slice(at+1)};
}
export function uniqueBy(list,col,path) {
  const out=new Map();
  for (const row of list) {
    const k=token(row[col],path+':'+row.line+' '+col);
    need(!out.has(k),'DUPLICATE_KEY',path+':'+row.line+' 重复的 '+col+' '+k);
    out.set(k,row);
  }
  return out;
}
export const SIDES=['left','right'];
export async function readSpec(io,path) {
  const spec=await io.json(path);
  onlyKeys(spec,['format','title','left','right','intent','cable'],path);
  need(spec.format==='pinweave/1','BAD_SCHEMA','需要 pinweave/1 配置文件');
  token(spec.title,'项目名称');
  const table=async(k)=>{
    const p=sibling(path,safeName(spec[k]));
    need(/\.csv$/i.test(p),'BAD_TYPE',p+' 应为 CSV');
    const rows=parseTable(await io.text(p),p,HEADERS[k]);
    return {path:p,rows,byId:uniqueBy(rows,'wire',p)};
  };
  const intent=await table('intent'),cable=await table('cable');
  for (const r of intent.rows) {
    const here=intent.path+':'+r.line;
    need(['signal','power','ground'].includes(r.kind),'BAD_KIND',here+' kind 需为 signal、power 或 ground');
    for (const k of SIDES) {
      endpoint(r[k+'_endpoint'],here);
      need(r.kind==='signal'||r['lock_'+k],'UNLOCKED_RAIL',here+' 电源和地必须明确锁定两端针号');
    }
  }
  for (const k of SIDES) {
    const side=spec[k];
    onlyKeys(side,['project','pcb','connector','bridges','firmware','device','footprint'],k);
    token(side.connector,k+' 连接器');
    if (side.pcb!=null) token(side.pcb,k+' PCB');
    if (side.device!=null) token(side.device,k+' device');
    if (side.footprint!=null) token(side.footprint,k+' footprint');
    side.project=sibling(path,safeName(side.project));
    need(side.bridges===undefined || (Array.isArray(side.bridges)&&side.bridges.length<=64),'BAD_BRIDGE',k+' 最多声明 64 个跨接元件');
    const declared=new Set();
    for (const pair of side.bridges||[]) {
      need(Array.isArray(pair) && pair.length===2,'BAD_BRIDGE','每个跨接必须给出两个焊盘');
      const [a,b]=pair.map(x=>endpoint(x,k+' 跨接'));
      need(a.ref===b.ref && a.pin!==b.pin && a.ref!==side.connector && !declared.has(a.ref),
        'BAD_BRIDGE','仅允许单个明确声明的二端元件跨接一次');
      declared.add(a.ref);
    }
  }
  return {spec,intent,cable};
}

// .ioc signal assignments are compared literally; no alternate-function guessing.
export async function readFirmware(io,parent,fw) {
  if (fw===undefined) return null;
  onlyKeys(fw,['ioc','map','ref','part','package','device','footprint'],'firmware');
  for(const k of ['ref','part','package']) token(fw[k],'firmware.'+k);
  const ioc=sibling(parent,safeName(fw.ioc)), map=sibling(parent,safeName(fw.map));
  need(/\.ioc$/i.test(ioc)&&/\.csv$/i.test(map),'BAD_TYPE','固件使用 .ioc 和焊盘映射 .csv');
  const rows=parseTable(await io.text(map),map,HEADERS.map);
  const pads=uniqueBy(rows,'pad',map); uniqueBy(rows,'gpio',map);
  for (const r of rows) need(/^P[A-Z]\d{1,2}$/.test(r.gpio),'BAD_GPIO',map+':'+r.line+' GPIO 应为 PA9 等短名');
  const config=new Map();
  const text=await io.text(ioc);
  for (const [index,raw] of text.split(/\r?\n/).entries()) {
    if (!raw.trim() || /^\s*[#!]/.test(raw)) continue;
    const pos=raw.indexOf('=');
    if (pos<0) continue;
    const original=raw.slice(0,pos).trim(), value=raw.slice(pos+1).trim();
    const signal=/^(P[A-Z]\d{1,2})(?:[- (].*)?\.Signal$/.exec(original);
    if (!signal && !['Mcu.Name','Mcu.Package'].includes(original)) continue;
    const k=signal?signal[1]:original;
    need(!config.has(k),'DUPLICATE_IOC',ioc+':'+(index+1)+' 重复配置 '+k);
    config.set(k,{value,line:index+1});
  }
  return {ioc,map,ref:fw.ref,pads,config,part:fw.part,package:fw.package,device:fw.device,footprint:fw.footprint};
}
