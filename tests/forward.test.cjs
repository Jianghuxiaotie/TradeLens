'use strict';
const {test,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
require('../src/import.js');
require('../src/forward.js');
const F=globalThis.TradeForward;
const start=Date.UTC(2025,0,1);
const day=86400000;
const lock=options=>F.lock({version:'v1',start,count:2,threshold:1,historical:true,...options});
const audit=text=>globalThis.TradeCSV.parse(text,'en',undefined,{audit:true});
function data(values,time=start) {
  return audit('id,time,symbol,side,gross,fee,funding,entryTime\n'+values.map((v,i)=>
    `row-${i},${time+i*day},PRIVATE,Long,${v},0,0,${time+i*day-3600000}`).join('\n'));
}
beforeEach(F.reset);

test('requires future UTC by default and refuses empty or invalid inputs',()=>{
  assert.throws(()=>lock({historical:false}),/past/);
  for (const value of ['',null,NaN,Infinity]) assert.throws(()=>lock({threshold:value}),/threshold/);
  for (const count of [0,1.5,100001]) assert.throws(()=>lock({count}),/count/);
  assert.throws(()=>lock({start:NaN}),/start/);
  assert.throws(()=>lock({version:'  '}),/version/);
  lock({start:Date.now()+day,historical:false});
  assert.equal(F.evaluate(data([9])).registered,0);
  assert.equal(F.saved().historical,false);
});

test('the first N eligible closes are inclusive and later rows stay out of the record',()=>{
  lock({start:start+day});
  const result=F.evaluate(data([-4,2,4,9089]));
  assert.deepEqual(result.settled,{first:start+day,mean:3,passed:true});
  assert.equal(result.windowEnd,start+2*day);
  assert.doesNotMatch(JSON.stringify(F.saved()),/PRIVATE|row-|9089/);
  assert.doesNotMatch(JSON.stringify(F.state()),/PRIVATE|row-|9089/);
});

test('entry cutoff excludes trades already open and requires complete entry dates',()=>{
  lock({requireEntry:true});
  const incomplete=data([2,3]);
  incomplete.trades[1].entryTime=null;
  assert.throws(()=>F.evaluate(incomplete),/entry/);
  assert.equal(F.evaluate(data([17,3])).registered,1);
  assert.equal(F.evaluate(data([17,3,5])).settled.mean,4);
});

test('zero and insufficient samples show progress only, even after restoring',()=>{
  lock({count:3});
  assert.equal(F.evaluate(data([5],start-day)).registered,0);
  assert.equal(F.saved().prefixHash,null);
  F.evaluate(data([123456,2]));
  const saved=JSON.stringify(F.saved());
  assert.doesNotMatch(saved,/mean|passed|123456|PRIVATE|row-|netUnits/);
  F.reset();
  F.restore(JSON.parse(saved));
  assert.equal(F.state().registered,2);
  assert.equal(F.state().settled,null);
  assert.equal(F.evaluate(data([123456,2,1])).settled.mean,41153);
});

test('cost columns, stable IDs and non-future closes required, with no partial state changes',()=>{
  lock();
  for(const key of ['hasId','hasFee','hasFunding']){
    const missing=data([1]); missing.audit[key]=false;
    assert.throws(()=>F.evaluate(missing),/columns/);
  }
  assert.throws(()=>F.evaluate({...data([1]),duplicates:1}),/duplicates/);
  assert.throws(()=>F.evaluate(data([1],Date.now()+60000)),/future/);
  assert.equal(F.state().registered,0);
});

test('revisions, old snapshots, truncation and inserted closes fail without losing progress',()=>{
  lock({count:4});
  const old=F.saved();
  const current=F.evaluate(data([1,2]));
  assert.throws(()=>F.restore(old),/revision/);
  assert.throws(()=>F.evaluate(data([1])),/revision/);
  assert.throws(()=>F.evaluate(data([1,7,2])),/revision/);
  const renamed=data([1,2,3]);
  renamed.trades[1].id='changed';
  assert.throws(()=>F.evaluate(renamed),/revision/);
  assert.deepEqual(F.saved(),current);
});

test('preview warning is time based and survives later registration and reopening',()=>{
  F.noteViewed([{time:start}]);
  lock();
  assert.equal(F.needsWarning([{time:start-1}]),false);
  assert.equal(F.needsWarning([{time:start}]),true);
  assert.equal(F.evaluate(data([1])).firstPreview,start);
  const saved=F.saved();
  F.reset();
  F.restore(saved);
  assert.equal(F.evaluate(data([1,2])).firstPreview,start);
  assert.equal(F.needsWarning([{time:start}]),false);
});

test('exposure during registration is remembered without raw rows or identifiers',()=>{
  lock();
  F.evaluate(data([1]));
  F.noteViewed([{time:start,id:'secret-id'}]);
  assert.equal(F.saved().firstPreview,start);
  assert.doesNotMatch(JSON.stringify(F.saved()),/secret-id/);
});

test('another version reusing a period is marked but resuming the same case is allowed',()=>{
  lock();
  F.evaluate(data([2,4]));
  const saved=F.saved();
  F.newCase();
  assert.equal(F.restore(saved).reused,false);
  lock({version:'v2'});
  assert.equal(F.evaluate(data([2,4])).reused,true);
  lock({version:'v3',start:start+2*day});
  assert.equal(F.evaluate(data([1,2],start+2*day)).reused,false);
});

test('a preview strictly beyond the first N closes does not contaminate that window',()=>{
  F.noteViewed([{time:start+day*2}]);
  lock();
  assert.equal(F.saved().firstPreview,start+day*2);
  assert.equal(F.evaluate(data([1,3,8])).firstPreview,null);
  lock({version:'later',start:start+day*2});
  assert.equal(F.evaluate(data([1,3,8,2])).firstPreview,start+day*2);
});

test('inconsistent, incomplete, or extra JSON content is rejected or discarded',()=>{
  lock();
  F.evaluate(data([1,2]));
  const saved=F.saved();
  for (const extra of [{threshold:'1'},{registered:-1},{count:1},{windowEnd:null},{settled:null},
    {historical:false},{createdAt:NaN},{prefixHash:'oops'},{settled:{...saved.settled,passed:false}}]){
    assert.throws(()=>F.restore({...saved,...extra}),/record/);
  }
  assert.throws(()=>F.restore(null),/record/);
  F.restore({...saved,rows:['hidden'],settled:{...saved.settled,private:'hidden'}});
  assert.deepEqual(F.saved(),saved);
});

test('decimal sums settle on the threshold after fees and funding',()=>{
  lock({threshold:.1,count:3});
  assert.equal(F.evaluate(data([.1,.1,.1])).settled.passed,true);
  lock({version:'v2',threshold:0,count:3});
  assert.equal(F.evaluate(data([.1,.2,-.3])).settled.mean,0);
  lock({version:'v3',threshold:1,count:1});
  const report=audit('time,symbol,side,gross,fee,funding,id\n2025-01-01,ETH,Long,2,1,-0.01,x');
  assert.deepEqual(F.evaluate(report).settled,{mean:.99,passed:false,first:start});
});
