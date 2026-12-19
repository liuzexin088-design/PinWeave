// Find a perfect matching, then test uniqueness by looking for an alternating cycle.
// Each domain is a set of usable terminal numbers for one wire. The pool is closed.
export function uniqueAssignment(domains) {
  const owner=new Map(), chosen=Array(domains.length);
  function take(i,visited) {
    for (const pin of domains[i]) {
      if (visited.has(pin)) continue;
      visited.add(pin);
      if (!owner.has(pin) || take(owner.get(pin),visited)) {
        owner.set(pin,i); chosen[i]=pin; return true;
      }
    }
    return false;
  }
  for (let i=0;i<domains.length;i++)
    if (!take(i,new Set())) return {state:'NONE'};
  const state=new Uint8Array(domains.length);
  function alternate(i) {
    if (state[i]) return state[i]===1;
    state[i]=1;
    for (const pin of domains[i]) if (pin!==chosen[i]) {
      if (!owner.has(pin) || alternate(owner.get(pin))) return true;
    }
    state[i]=2;
    return false;
  }
  for (let i=0;i<domains.length;i++) if (alternate(i)) return {state:'AMBIGUOUS'};
  return {state:'UNIQUE',chosen};
}

export function candidate(rows,globalIssues) {
  if (!globalIssues.length && rows.every(r=>r.status==='PASS')) return {state:'CLEAN',reason:'约定范围内无需调整'};
  if (globalIssues.length || rows.some(r=>r.issues.some(x=>x.code!=='ROUTE')))
    return {state:'BLOCKED',reason:'存在锁定、覆盖、固件或证据问题，不生成换位表'};
  const proposal=rows.map(r=>({wire:r.wire})),changes=[];
  for (const side of ['left','right']) {
    const pool=new Set(rows.map(r=>r[side].actual.pin));
    const domains=rows.map(r=>{
      const end=r[side];
      return end.candidates.filter(n=>pool.has(n) && (!end.lock||n===end.lock));
    });
    const result=uniqueAssignment(domains);
    if (result.state!=='UNIQUE')
      return {state:result.state,reason:result.state==='NONE'?'现有端子无法满足全部约束':'存在多种满足条件的接法，需人工判定'};
    for (const [i,n] of result.chosen.entries()) {
      const row=rows[i], was=row[side].actual.pin;
      proposal[i][side+'_pin']=n;
      if (n!==was) changes.push({wire:row.wire,side,from:was,to:n});
    }
  }
  return {state:'UNIQUE',reason:'只调整现有端子表，锁定针保持不变',proposal,changes};
}
