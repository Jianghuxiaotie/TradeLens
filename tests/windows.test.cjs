'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../src/windows.js');
require('../src/demo.js');
require('../src/import.js');
const {scan,observe}=globalThis.TradeWindows;
const hour=3600000;
const rows=amounts=>amounts.map((net,i)=>({time:i*hour,net}));

test('close windows include both end positions, keep stable ties and accept an entire ledger',()=>{
  const ledger=rows([8,-3,1,4,-6,11]);
  const {windows,high,low,total}=scan(ledger,2);
  assert.deepEqual(windows.map(x=>x.net),[5,-2,5,-2,5]);
  assert.deepEqual(windows.at(-1),{start:4,end:6,count:2,net:5});
  assert.deepEqual([high,low,total],[0,1,15]);
  assert.deepEqual(scan(ledger,6).windows,[{start:0,end:6,count:6,net:15}]);
  assert.equal(scan(rows([-3]),1).shortest,null);
});

test('hourly outages sort by entry, include tied starts once, exclude the end and incomplete windows',()=>{
  const base=Date.UTC(2024,1,29,23);
  const entries=[hour,0,2*hour,0,hour-1,3*hour];
  const ledger=rows([16,1,32,2,4,64]).map((row,i)=>
    Object.freeze({...row,time:base+(i+5)*hour,entryTime:base+entries[i]}));
  const result=scan(Object.freeze(ledger),1,true);
  assert.deepEqual(result.rows.map(x=>x.net),[1,2,4,16,32,64]);
  assert.deepEqual(result.windows,[
    {start:0,end:3,count:3,net:7},
    {start:2,end:4,count:2,net:20},
    {start:3,end:4,count:1,net:16},
    {start:4,end:5,count:1,net:32},
  ]);
  assert.deepEqual([result.high,result.low],[3,0]);
  assert.deepEqual(scan(ledger,3,true).windows,[{start:0,end:5,count:5,net:55}]);
  assert.deepEqual(scan(ledger,4,true).windows,[]);
  assert.deepEqual(ledger.map(x=>x.net),[16,1,32,2,4,64]);
});

// Independent exhaustive reference. Among equal lengths take the largest net,
// and retain the first starting index if that also ties.
function shortestQuarter(amounts) {
  const sum=amounts.reduce((a,b)=>a+b,0);
  if (sum<=0) return null;
  for (let count=1;count<=amounts.length;count++) {
    let best=null;
    for (let start=0;start+count<=amounts.length;start++) {
      const end=start+count;
      const net=amounts.slice(start,end).reduce((a,b)=>a+b,0);
      if (net*4>=sum && (!best || net>best.net)) best={start,end,count,net};
    }
    if (best) return best;
  }
}

test('shortest quarter agrees with brute force across gains, flats and intervening losses',()=>{
  for (const values of [[3,3,-1,3,3,3,3,3,3],[8,-1,8,-1,8,-1,8,-1,8,-1,8],[3,-7,4],[-1,0,-1],[4,4,4,4]]) {
    assert.deepEqual(scan(rows(values),1).shortest,shortestQuarter(values));
  }
  for (let code=0;code<3**7;code++) {
    const values=Array.from({length:7},(_,i)=>[-2,0,3][Math.floor(code/3**i)%3]);
    assert.deepEqual(scan(rows(values),3).shortest,shortestQuarter(values));
  }
});

test('decimal cancellation and equal-sized cash ties preserve the zero boundary and earliest window',()=>{
  assert.equal(scan(rows([.1,.2,-.3]),1).shortest,null);
  const {high,low,shortest}=scan(rows([.1,.1,.1,.1]),1);
  assert.deepEqual([high,low,shortest.start],[0,0,0]);
});

test('reject empty ledgers, bad lengths and missing entries in hourly mode',()=>{
  for (const count of [0,-2,NaN,1.5,Infinity,3]) {
    assert.throws(()=>scan(rows([1,2]),count),RangeError);
    assert.throws(()=>observe(rows([1,2]),count),RangeError);
  }
  assert.throws(()=>scan([],1),RangeError);
  assert.throws(()=>observe([],1),RangeError);
  for (const entryTime of [null,undefined,NaN]) {
    assert.throws(()=>scan([{net:1,entryTime}],1,true),/Entry time/);
  }
});

test('observations hold out the newest block, dropping only the earliest remainder',()=>{
  const output=observe(rows([99,5,-6,-1,0,3,2,-4,-3,-5,-2,0,-1]),4);
  assert.equal(output.unused,1);
  assert.deepEqual(output.history,[
    {start:1,end:5,net:-2,depth:7,longest:2},
    {start:5,end:9,net:-2,depth:7,longest:2},
  ]);
  assert.deepEqual(output.recent,{start:9,end:13,net:-8,depth:8,longest:2});
  assert.deepEqual(output.metrics.map(m=>[m.key,m.worse,m.median,m.extreme,m.flag]),[
    ['net',0,-2,-2,false],['depth',0,7,7,false],['longest',2,2,2,false]
  ]);
  const only=observe(rows([-1,0,-2]),3);
  assert.equal(only.history.length,0);
  assert.equal(only.recent.longest,1);
  assert.ok(only.metrics.every(x=>x.worse===undefined && !x.flag));
});

test('tail review requires ten earlier blocks, includes ties, and uses the adverse tail of each metric',()=>{
  const blocks=(good,bad)=>observe(rows([
    ...Array(good).fill([2,-1]).flat(),...Array(bad).fill([-3,-2]).flat(),-3,-2
  ]),2);
  assert.ok(blocks(9,0).metrics.every(x=>x.worse===0 && !x.flag));
  assert.ok(blocks(9,1).metrics.every(x=>x.worse===1 && x.flag));
  assert.ok(blocks(8,2).metrics.every(x=>x.worse===2 && !x.flag));
  const evenly=observe(rows([4,1,2,-1,7]),1);
  assert.equal(evenly.metrics[0].median,1.5);
  assert.equal(evenly.metrics[0].worse,4);
  assert.equal(evenly.metrics[1].extreme,1);
  assert.equal(evenly.metrics[1].worse,4);
});

test('synthetic ledger covers all fixed windows and isolates the last 20 closes',()=>{
  const ledger=globalThis.TradeCSV.parse(globalThis.TradeDemo).trades;
  const {windows,total,high,low,shortest}=scan(ledger,5);
  assert.equal(windows.length,251);
  assert.equal(total.toFixed(2),'12486.72');
  assert.deepEqual([high,low,shortest.count],[94,147,19]);
  assert.deepEqual([windows[high].net.toFixed(2),windows[low].net.toFixed(2)],['1439.50','-1368.42']);
  const result=observe(ledger,20);
  assert.deepEqual([result.unused,result.history.length,result.recent.start],[15,11,235]);
  assert.equal(result.recent.net.toFixed(2),'2346.72');
  assert.ok(result.metrics.every(m=>!m.flag));
});
