// Original, deliberately small EDA connectivity fixtures. No manufacturing geometry.
// Nothing in the application reads a test oracle or a preset list of outcomes.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const root=fileURLToPath(new URL('../examples/',import.meta.url));
async function save(name,value) {
  const p=path.join(root,name);
  await fs.mkdir(path.dirname(p),{recursive:true});
  await fs.writeFile(p,(typeof value==='string'?value.trimEnd():JSON.stringify(value,null,2))+'\n');
}
const uid=s=>createHash('sha256').update('PinWeave demo v1 | '+s).digest('hex').slice(0,16);

async function fixture(folder,title,parts) {
  const uuid=uid(title), board=uid('board-'+title);
  await save(folder+'/'+title+'.eprj3',{name:title,format:'folder',pcb_count:1,profile:{
    boards:{[board]:{uuid:board,title,zIndex:1}},pcbs:{[uuid]:{uuid,title,board,parent_uuid:''}}}});
  const lines=[];
  function record(type,id,body) {
    const h={type,ticket:lines.length+1};
    if(id!==null) h.id=Array.isArray(id)?JSON.stringify(id):id;
    lines.push(JSON.stringify(h)+'||'+JSON.stringify(body)+'|');
  }
  record('DOCHEAD',null,{docType:'PCB',uuid,version:'1'});
  record('META','META',{title,board,source:'',parent:''});
  const nets=new Set(Object.values(parts).flatMap(p=>Object.values(p.nets)));
  for (const net of nets) record('NET',['NET',net],{netType:null,specialColor:null,retLine:true});
  for(const [ref,p] of Object.entries(parts)) {
    const id=uid(title+ref);
    record('COMPONENT',id,{partitionId:'',groupId:0,layerId:1,x:p.x,y:p.y,angle:0,attrs:{'Unique ID':ref},locked:false,zIndex:-1});
    let n=0;
    for (const [pad,padNet] of Object.entries(p.nets))
      record('PAD_NET',['PAD_NET',id,pad,'e'+(++n)],{partitionId:'',padNet,padLen:null,attrsMap:{}});
    for (const [key,value] of [['Designator',ref],['Device',uid(p.type)],['Footprint',uid(p.pkg)]])
      record('ATTR',id+'-'+key,{parentId:id,layerId:3,key,value,keyVisible:false,valueVisible:key==='Designator'});
  }
  await save(folder+'/pcb/'+title+'.epcb2',lines.join('\n'));
}
const mcu=(nets)=>({type:'stm32f103c8',pkg:'LQFP48',x:500,y:500,nets});
const header=(nets)=>({type:'socket-'+nets.length,pkg:'header-'+nets.length,x:980,y:480,nets:Object.fromEntries(nets.map((n,i)=>[i+1,n]))});
const left=(names)=>({
  U1:mcu({18:names[3],19:names[4],23:names[5],24:names[0],30:'TX_CORE',31:names[2]}),
  R1:{type:'series',pkg:'0402',x:800,y:430,nets:{1:'TX_CORE',2:names[1]}},
  J1:header(names)
});
const base=['3V3','LOG_TX','LOG_RX','WAKE','READY','GND'];
const swapped=left(base);
[swapped.J1.nets[2],swapped.J1.nets[3]]=[swapped.J1.nets[3],swapped.J1.nets[2]];
const changed=left(base);
[changed.U1.nets[30],changed.U1.nets[31]]=[changed.U1.nets[31],changed.U1.nets[30]];
const shorted=left(base);
shorted.U1.nets[31]='TX_CORE';
const rail=left(base);
[rail.J1.nets[1],rail.J1.nets[6]]=[rail.J1.nets[6],rail.J1.nets[1]];
for(const [folder,parts] of Object.entries({revA:left(base),revB:swapped,
  renamed:left(['VDD_A','DEBUG_OUT','DEBUG_IN','CTRL_A','ACK_A','0V']),
  silicon:changed,merged:shorted,rail})) await fixture(folder,'Control',parts);
await fixture('panel','Panel',{
  J2:header(['V_PANEL','IN_A','OUT_A','ARM','DONE','GND_B']),
  U2:mcu({18:'ARM',19:'DONE',23:'GND_B',24:'V_PANEL',30:'OUT_A',31:'IN_A'})
});
const config=(tx,rx,p0,p1)=>[
  '# PinWeave synthetic .ioc subset, not a complete CubeMX project',
  'Mcu.Name=STM32F103C8Tx','Mcu.Package=LQFP48',
  'PA9.Signal='+tx,'PA10.Signal='+rx,'PB0.Signal='+p0,'PB1.Signal='+p1
].join('\n');
await save('fw/pads.csv','pad,gpio\n30,PA9\n31,PA10\n18,PB0\n19,PB1');
await save('fw/control.ioc',config('USART1_TX','USART1_RX','GPIO_Output','GPIO_Input'));
await save('fw/panel.ioc',config('USART1_TX','USART1_RX','GPIO_Input','GPIO_Output'));
await save('fw/stale.ioc',config('GPIO_Output','USART1_RX','GPIO_Output','GPIO_Input'));
await save('fw/partial.ioc',config('USART1_TX','USART1_RX','GPIO_Output','GPIO_Input').replace('PA10.Signal=USART1_RX\n',''));
await save('intent.csv',[
  'wire,kind,left_endpoint,right_endpoint,left_signal,right_signal,lock_left,lock_right',
  'VDD,power,U1.24,U2.24,,,1,1',
  'TX,signal,U1.30,U2.31,USART1_TX,USART1_RX,,',
  'RX,signal,U1.31,U2.30,USART1_RX,USART1_TX,,',
  'WAKE,signal,U1.18,U2.18,GPIO_Output,GPIO_Input,,',
  'READY,signal,U1.19,U2.19,GPIO_Input,GPIO_Output,,',
  'GND,ground,U1.23,U2.23,,,6,6'
].join('\n'));
const wires='wire,left_pin,right_pin\nVDD,1,1\nTX,2,2\nRX,3,3\nWAKE,4,4\nREADY,5,5\nGND,6,6';
await save('straight.csv',wires);
await save('revised.csv',wires.replace('TX,2,2','TX,3,2').replace('RX,3,3','RX,2,3'));
await save('missing.csv',wires.replace('WAKE,4,4\n',''));
await save('clash.csv',wires.replace('RX,3,3','RX,3,2'));
const firmware=(ref,name)=>({ref,part:'STM32F103C8Tx',package:'LQFP48',device:uid('stm32f103c8'),footprint:uid('LQFP48'),map:'fw/pads.csv',ioc:'fw/'+name+'.ioc'});
for (const [key,title,dir='revA',fw='control',cable='straight'] of [
  ['good','原版 · 六芯直通'],
  ['swap','改版 · 沿用旧线束','revB'],
  ['fixed','改版 · 线束已同步','revB','control','revised'],
  ['rename','仅改网名 · 端点不变','renamed'],
  ['stale','固件 · TX 被设为普通输出','revA','stale'],
  ['unknown','缺证 · 未配置 PA10','revA','partial'],
  ['rail','异常 · 电源与地对调','rail'],
  ['lost','异常 · 缺少唤醒线','revA','control','missing'],
  ['clash','异常 · 两根线占用同一针','revA','control','clash'],
  ['merge','异常 · 信号共网','merged'],
  ['chip','改版 · 芯片侧焊盘换网','silicon']
]) await save(key+'.json',{
  format:'pinweave/1',title,intent:'intent.csv',cable:cable+'.csv',
  left:{project:dir+'/Control.eprj3',pcb:'Control',connector:'J1',device:uid('socket-6'),bridges:[['R1.1','R1.2']],firmware:firmware('U1',fw)},
  right:{project:'panel/Panel.eprj3',pcb:'Panel',connector:'J2',device:uid('socket-6'),firmware:firmware('U2','panel')}
});
await fixture('jig','Bed',{
  J9:header(['REF_0','CLK_SENSE','IO_SENSE','REF_V']),
  ...Object.fromEntries(['REF_0','CLK_SENSE','IO_SENSE','REF_V'].map((net,i)=>
    ['TP'+(i+1),{type:'testpoint',pkg:'probe',x:100,y:200+i*100,nets:{1:net}}]))
});
console.log('Wrote deterministic connectivity fixtures to examples/');
