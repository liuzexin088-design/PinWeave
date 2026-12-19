import { need, order } from './io.mjs';
import { loadBoard, lookup, pinName } from './eda.mjs';
import { endpoint, readFirmware } from './spec.mjs';

export const SIDE_LABEL={left:'左端',right:'右端'};
export const LABELS={NO_REF:'位号不存在',NO_PAD:'没有焊盘记录',MULTI_NET:'同针出现不同网络',EMPTY_NET:'焊盘未分配网络'};
export const finding=(level,code,side,message)=>({level,code,side,message});
export const verdict=issues=>issues.some(x=>x.level==='FAIL')?'FAIL':issues.length?'REVIEW':'PASS';
const coord=(board,pt)=>lookup(board,pt.ref,pt.pin);
function addEdge(map,a,b) {
  if (!map.has(a.net)) map.set(a.net,[]);
  map.get(a.net).push({from:a,to:b});
}
// Search across explicitly declared links only. No part-name or resistance inference.
function pathsFrom(edges,net) {
  const paths=new Map([[net,[]]]), queue=[net];
  for (let i=0;i<queue.length;i++) {
    const start=queue[i];
    for (const edge of edges.get(start)||[]) if (!paths.has(edge.to.net)) {
      paths.set(edge.to.net,[...paths.get(start),edge]);
      queue.push(edge.to.net);
    }
  }
  return paths;
}
export async function prepareSide(io,path,config,side,globalIssues) {
  const board=await loadBoard(io,config.project,config.pcb);
  const firmware=await readFirmware(io,path,config.firmware);
  const conn=board.refs.get(config.connector), edges=new Map(),cache=new Map();
  const issue=(level,code,msg)=>globalIssues.push(finding(level,code,side,msg));
  if (!conn) issue('REVIEW','NO_CONNECTOR','未找到连接器 '+config.connector);
  for (const key of ['device','footprint']) {
    if (config[key] && conn?.[key]!==config[key]) issue(conn?.[key]?'FAIL':'REVIEW','CONNECTOR_ID','连接器 '+key+' 与声明不一致或缺失');
  }
  for (const pair of config.bridges||[]) {
    const [a,b]=pair.map(s=>coord(board,endpoint(s,'跨接元件')));
    if (a.issue || b.issue || board.refs.get(a.ref)?.pads.size!==2) {
      issue('REVIEW','BRIDGE_UNKNOWN','需核对跨接元件 '+pair.join(' ↔ ')+'，要求两个不同的有效焊盘');
      continue;
    }
    addEdge(edges,a,b); addEdge(edges,b,a);
  }
  function paths(net) {
    if (!cache.has(net)) cache.set(net,pathsFrom(edges,net));
    return cache.get(net);
  }
  const inputs=[...(conn?.pads.keys()||[])].sort(order).map(n=>lookup(board,config.connector,n));
  need(inputs.length<=2048,'TOO_MANY_PINS','单个连接器超过 2048 针');
  return {board,firmware,inputs,config,side,paths};
}
function checkFirmware(fw,p,target,board,emit) {
  if (!target) return null;
  const detail={expected:target,actual:null};
  if (!fw || p.ref!==fw.ref) {
    emit('REVIEW','NO_FIRMWARE','未提供 '+p.ref+' 对应的固件配置和针脚映射');
    return detail;
  }
  const pad=fw.pads.get(p.pin), part=board.refs.get(p.ref);
  const actual=pad&&fw.config.get(pad.gpio);
  Object.assign(detail,{ioc:fw.ioc,map:fw.map,mapLine:pad?.line??null,gpio:pad?.gpio??null,
    actual:actual?.value??null,line:actual?.line??null,checks:[]});
  for (const key of ['device','footprint']) if (fw[key] && part?.[key]!==fw[key])
    emit(part?.[key]?'FAIL':'REVIEW','MCU_ID','芯片 '+key+' 与声明不一致或缺失');
  for (const [key,expected] of [['Mcu.Name',fw.part],['Mcu.Package',fw.package]]) {
    const value=fw.config.get(key);
    detail.checks.push({key,expected,actual:value?.value??null,line:value?.line??null});
    if (!value?.value) emit('REVIEW','FW_ID_MISSING','缺少 '+key);
    else if (value.value!==expected) emit('FAIL','FW_ID',key+' 应为 '+expected+'，实为 '+value.value);
  }
  if (!pad) emit('REVIEW','NO_GPIO','映射表中没有 '+pinName(p));
  else if (!actual?.value) emit('REVIEW','NO_SIGNAL','配置文件没有 '+pad.gpio+'.Signal');
  else if (actual.value!==target) emit('FAIL','FW_SIGNAL',pad.gpio+' 应为 '+target+'，实为 '+actual.value);
  return detail;
}
export function evaluateEnd(ctx,intent,wire,issues) {
  const {board,side,config,firmware,inputs,paths}=ctx;
  const emit=(level,code,msg)=>issues.push(finding(level,code,side,msg));
  const expected=coord(board,endpoint(intent[side+'_endpoint'],intent.wire));
  const lock=intent['lock_'+side], num=wire?.[side+'_pin']||'';
  const actual=lookup(board,config.connector,num);
  const reachable=actual.issue?new Map():paths(actual.net);
  const goal=expected.issue?new Map():paths(expected.net);
  const candidates=inputs.filter(p=>!p.issue && goal.has(p.net)).map(p=>p.pin);
  const reached=expected.issue?[]:[...board.refs.get(expected.ref).pads.values()]
    .filter(p=>!p.conflict && p.net && reachable.has(p.net))
    .map(p=>lookup(board,p.ref,p.pin)).sort((a,b)=>order(a.pin,b.pin));
  if (expected.ref===config.connector) emit('REVIEW','SELF_CHECK','期望端点必须独立于被测连接器');
  if (lock && num && lock!==num) emit('FAIL','LOCK','锁定针为 '+lock+'，线束表填的是 '+num);
  if (expected.issue) emit('REVIEW',expected.issue,pinName(expected)+' '+LABELS[expected.issue]);
  if (!num) emit('FAIL','MISSING_PIN','线束缺少端子号');
  else if (actual.issue) emit('REVIEW',actual.issue,pinName(actual)+' '+LABELS[actual.issue]);
  else if (!expected.issue && !reachable.has(expected.net)) {
    const observed=reached.length?'，同网目标为 '+reached.map(pinName).join('、'):'';
    emit('FAIL','ROUTE',pinName(actual)+' 未连到约定的 '+pinName(expected)+observed);
  }
  const fw=checkFirmware(firmware,expected,intent[side+'_signal'],board,emit);
  return {actual,expected,reached,lock,candidates,via:reachable.get(expected.net)||[],firmware:fw,
    expectedDevice:board.refs.get(expected.ref)?.device||'',expectedFootprint:board.refs.get(expected.ref)?.footprint||''};
}
