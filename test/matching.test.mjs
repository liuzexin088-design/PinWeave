import {test} from 'node:test';
import assert from 'node:assert/strict';
import {uniqueAssignment} from '../lib/matching.mjs';
import {parseTable,HEADERS,csvLine} from '../lib/spec.mjs';

test('match count agrees with independent exhaustive enumeration through 4x4',()=>{
  function count(domains,i=0,used=0) {
    if(i===domains.length) return 1;
    let n=0;
    for(const x of domains[i]) if(!(used & (1<<x))) n+=count(domains,i+1,used|(1<<x));
    return n;
  }
  for(let n=1;n<=4;n++) for(let mask=0;mask<2**(n*n);mask++) {
    const domains=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>j)
      .filter(j=>mask & (1<<(i*n+j))));
    const result=uniqueAssignment(domains), expected=count(domains);
    assert.equal(result.state,expected===0?'NONE':expected===1?'UNIQUE':'AMBIGUOUS');
    if (expected===1) {
      assert.equal(new Set(result.chosen).size,n);
      assert(result.chosen.every((pin,i)=>domains[i].includes(pin)));
    }
  }
});
test('rectangular domains do not claim unique solutions with spare pins',()=>{
  assert.equal(uniqueAssignment([['a','b'],['b','c']]).state,'AMBIGUOUS');
});
test('CSV accepts BOM, reordering and escaped names; rejects duplicates and malformed quotes',()=>{
  const fields=HEADERS.cable;
  const [row]=parseTable('\uFEFFright_pin,wire,left_pin\r\n3,"W""1,2",A1\r\n','c',fields);
  assert.deepEqual(row,{wire:'W"1,2',left_pin:'A1',right_pin:'3',line:2});
  assert.throws(()=>parseTable('wire,wire,left_pin\n1,2,3','c',fields),{code:'CSV_HEADER'});
  assert.throws(()=>parseTable('wire,left_pin,right_pin\n"x,2,3','c',fields),{code:'CSV_QUOTE'});
  assert.equal(csvLine(['=2+1','a,b','"x"']),"'=2+1,\"a,b\",\"\"\"x\"\"\"");
});
