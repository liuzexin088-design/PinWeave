import { order } from '../lib/io.mjs';
import { pinName } from '../lib/eda.mjs';
import { escapeText, STATUS_TEXT } from '../lib/report.mjs';

const h=escapeText;
function short(s,w) {
  const chars=Array.from(String(s));
  return h(chars.length>w?chars.slice(0,w-1).join('')+'…':chars.join(''));
}
const text=(x,y,label,fill,size=14,anchor='start',extra='')=>
  '<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" fill="'+fill+'" font-size="'+size+'" '+extra+'>'+label+'</text>';

export function loom(report,selected,compact=false) {
  const {rows,boards}=report;
  const ports=k=>[...new Set([...boards[k].pins.map(p=>p.pin),...rows.map(r=>r[k].actual.pin).filter(Boolean)])].sort(order);
  const left=ports('left'),right=ports('right');
  const n=Math.max(1,rows.length,left.length,right.length),dy= n>12?40:53;
  const top=61,H=top+(n-1)*dy+34,W=compact?520:840;
  const ax=compact?143:233,bx=W-ax,m=W/2,edge=compact?10:17;
  const start=ax+14,stop=bx-14;
  const xy=i=>top+i*dy;
  const labelColor='#a4c3d0',muted='#8eacbb',ink='#f2faff';
  const color=r=>r.status==='FAIL'?'#ff9079':r.status==='REVIEW'?'#f6cf6f':r.kind==='signal'?'#50dabd':'#a8bdd2';
  let out='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+W+' '+H+'" role="group" aria-label="线束图，按物理针号排列，点选查看证据">';
  const title=(x,name,anchor)=>text(x,22,short(name,compact?13:25),labelColor,compact?12:13,anchor,'font-weight="600"');
  out+=title(edge,boards.left.title+' / '+boards.left.connector,'start')+title(W-edge,boards.right.title+' / '+boards.right.connector,'end');
  out+=text(m,22,'HARNESS','#9cbcca',11,'middle','letter-spacing="2"');
  for(const x of [ax,bx]) {
    out+='<rect x="'+(x-18)+'" y="35" width="36" height="'+(H-44)+'" rx="9" fill="#203d4e" stroke="#456173"/>';
    for (const [i,pin] of (x===ax?left:right).entries()) {
      const y=xy(i);
      out+='<rect x="'+(x-13)+'" y="'+(y-13)+'" width="26" height="26" rx="5" fill="#0c2130" stroke="#567484"/>';
      out+=text(x,y+4,short(pin,4),muted,12,'middle');
    }
  }
  const occ={left:new Map(),right:new Map()};
  for(const r of rows)for(const k of ['left','right']){
    const index=r[k].actual.pin;
    occ[k].set(index,(occ[k].get(index)||0)+1);
  }
  const route=(r,i)=>{
    const selectedRow=i===selected;
    const ca=color(r),la=r.left.actual,ra=r.right.actual;
    const li=left.indexOf(la.pin),ri=right.indexOf(ra.pin),a=xy(li<0?i:li),b=xy(ri<0?i:ri);
    const u=xy(i),stroke=selectedRow?3.8:2.6,cw=Math.min(compact?80:108,Math.max(compact?56:76,28+Array.from(r.wire).length*9));
    const one=m-cw/2,two=m+cw/2;
    const path='M '+start+' '+a+' C '+(start+(one-start)*.44)+' '+a+' '+(one-(one-start)*.44)+' '+u+' '+one+' '+u+
      ' M '+two+' '+u+' C '+(two+(stop-two)*.44)+' '+u+' '+(stop-(stop-two)*.44)+' '+b+' '+stop+' '+b;
    const missing=!la.pin||!ra.pin;
    let s='<g class="route '+(selectedRow?'chosen':'')+'" data-pick="'+i+'" tabindex="0" role="button" aria-pressed="'+selectedRow+'" aria-label="'+h(r.wire+' '+pinName(la)+' 到 '+pinName(ra)+' '+STATUS_TEXT[r.status])+'">';
    s+='<title>'+h(r.wire+' · '+la.net+' → '+ra.net+' · '+STATUS_TEXT[r.status])+'</title>';
    s+='<rect x="3" y="'+(u-dy/2+2)+'" width="'+(W-6)+'" height="'+(dy-4)+'" fill="transparent"/>';
    s+='<path d="'+path+'" fill="none" stroke="#102636" stroke-width="8"/><path class="hilite" d="'+path+'" fill="none" stroke="'+ca+'" stroke-opacity=".18" stroke-width="13"/>';
    s+='<path d="'+path+'" fill="none" stroke="'+ca+'" stroke-linecap="round" stroke-width="'+stroke+'" '+(missing?'stroke-dasharray="6 7"':'')+'/>';
    for (const [k,pt,y,x] of [['left',la,a,ax],['right',ra,b,bx]]) {
      if(!pt.pin) continue;
      const isLeft=k==='left',pos=isLeft?edge:W-edge,anchor=isLeft?'start':'end';
      const dev=r[k],match=!pt.issue&&!dev.expected.issue&&dev.candidates.includes(pt.pin);
      const ac=match?'#dceaf0':ca;
      const actual=dev.reached.map(pinName).join(' ');
      const label=actual||(pt.issue?'?':'—');
      if(occ[k].get(pt.pin)>1) {
        s+='<rect x="'+(x-14)+'" y="'+(y-13)+'" rx="5" width="28" height="26" fill="#ff9079"/>';
        s+=text(x,y+5,'!','#112532',15,'middle','font-weight="bold"');
        s+=text(pos,y+5,'针号重复','#ff9883',13,anchor,'class="cn"'); continue;
      }
      s+='<rect x="'+(x-13)+'" y="'+(y-13)+'" rx="5" width="26" height="26" fill="'+(selectedRow?ca:'#102939')+'" stroke="'+ca+'" stroke-width="'+(selectedRow?2:1.1)+'"/>';
      s+=text(x,y+4.5,short(pt.pin,4),selectedRow?'#0b2632':ca,pt.pin.length>2?10:13,'middle','font-weight="700"');
      const dx=isLeft?ax-30:bx+30;
      if(compact){
        s+=text(pos,y-1,short(pt.net||'—',14),ac,13,anchor,'font-weight="600"');
        s+=text(pos,y+13,short(label,15),match?muted:ca,11,anchor);
      }else{
        s+=text(pos,y+5,short(label,10),match?labelColor:ca,14,anchor);
        s+=text(dx,y+5,short(pt.net||'—',12),ac,15,isLeft?'end':'start','font-weight="600"');
      }
    }
    s+='<rect class="focusbox" x="'+one+'" y="'+(u-14)+'" width="'+cw+'" height="28" rx="7" fill="'+(selectedRow?ca:'#132d3e')+'" stroke="'+ca+'" stroke-opacity="'+(selectedRow?1:.65)+'"/>';
    s+=text(m,u+4.5,short(r.wire,compact?8:12),selectedRow?'#0e2735':ca,compact?12:14,'middle','font-weight="700"');
    if(r.status!=='PASS'){
      const px=two+13;
      s+='<circle cx="'+px+'" cy="'+u+'" r="8.5" fill="'+ca+'" stroke="#132938" stroke-width="2"/>';
      s+=text(px,u+4,r.status==='FAIL'?'!':'?','#0e2735',12,'middle','font-weight="800"');
    }
    return s+'</g>';
  };
  for(const [i,r] of rows.entries()) if (i!==selected) out+=route(r,i);
  if (rows[selected]) out+=route(rows[selected],selected);
  return out+'</svg>';
}
