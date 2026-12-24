'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../src/statement-ledger.js');
const {analyze} = globalThis.StatementLedger;
const code = '000001';
const otherCode = '600001';
const start = Date.parse('2025-02-10T09:30:00+08:00');
const day = 86400000;
const empty = {gross:null,fee:null,net:null,wins:null};

function fill(line,side,options={}) {
  return Object.freeze({line,side,time:start+line*day,hasTime:true,code,
    qty:100,amount:100000n,fee:500n,...options});
}

test('flat-to-flat cycles include all fees, split sales and re-entries while still holding',()=>{
  const rows = Object.freeze([
    fill(1,'buy',{qty:200,amount:200000n}),
    fill(2,'sell',{amount:110000n}),
    fill(3,'buy',{amount:102000n}),
    fill(4,'sell',{qty:200,amount:215000n,fee:550n}),
    fill(5,'buy'),
    fill(6,'sell',{amount:99500n})
  ]);
  const result = analyze(rows);
  assert.equal(result.cycles.length,2);
  assert.deepEqual(result.cycles[0],{
    code,entryTime:start+day,time:start+4*day,qty:300,remaining:0,lines:[1,2,3,4],
    buy:3020,sell:3250,fee:20.5,gross:230,net:209.5
  });
  assert.equal(result.cycles[1].net,-15);
  assert.deepEqual(result.stats,{gross:225,fee:30.5,net:194.5,wins:1});
  assert.deepEqual(result.open,[]);
  assert.deepEqual(result.excluded,[]);
});

test('cycles keep closing order across symbols and exact fen through aggregation',()=>{
  const result = analyze([
    fill(1,'buy',{fee:0n}),
    fill(2,'buy',{code:otherCode,fee:0n}),
    fill(3,'sell',{code:otherCode,amount:100010n,fee:0n}),
    fill(4,'sell',{amount:100020n,fee:0n}),
    fill(5,'buy'),
    fill(6,'sell',{amount:101000n})
  ]);
  assert.deepEqual(result.cycles.map(p=>p.code),[otherCode,code,code]);
  assert.deepEqual(result.stats,{gross:10.3,fee:10,net:0.3,wins:2});
});

test('an open position preserves turnover, remaining shares and lines without unrealized P&L',()=>{
  const openRows = [
    fill(3,'buy',{qty:300,amount:300000n}),
    fill(4,'sell',{amount:110000n,fee:null})
  ];
  assert.deepEqual(analyze(openRows),{
    cycles:[],open:[{code,qty:300,remaining:200,entryTime:start+3*day,time:start+4*day,
      buy:3000,sell:1100,fee:null,gross:null,net:null,lines:[3,4]}],
    excluded:[],stats:empty
  });
  const result = analyze([fill(1,'buy'),fill(2,'sell'),...openRows]);
  assert.deepEqual(result.stats,{gross:0,fee:10,net:-10,wins:0});
  assert.equal(result.open.length,1);
});

test('missing fees on a closed cycle withhold net totals and wins without losing known fees on other cycles',()=>{
  for (const missing of [1,2]) {
    const result=analyze([
      fill(1,'buy',{fee:missing===1?null:0n}),
      fill(2,'sell',{fee:missing===2?null:0n,amount:101000n}),
      fill(3,'buy'),fill(4,'sell',{amount:102000n})
    ]);
    assert.deepEqual(result.cycles.map(p=>[p.fee,p.gross,p.net]),[[null,10,null],[10,20,10]]);
    assert.deepEqual(result.stats,{gross:30,fee:null,net:null,wins:null});
  }
});

test('a sale without inventory excludes the entire symbol, even earlier complete cycles',()=>{
  for (const prior of [[],[fill(1,'buy'),fill(2,'sell'),fill(3,'buy')]]) {
    const result = analyze([...prior,
      fill(4,'sell',{qty:200}),fill(5,'buy'),fill(6,'sell'),
      fill(7,'buy',{code:otherCode}),fill(8,'sell',{code:otherCode})]);
    assert.deepEqual(result.excluded,[{code,reason:'short',line:4}]);
    assert.deepEqual(result.open,[]);
    assert.deepEqual(result.cycles.map(p=>p.code),[otherCode]);
    assert.deepEqual(result.stats,{gross:0,fee:10,net:-10,wins:0});
  }
});

test('corporate actions exclude the related code; ignored and uncoded rows have no effect',()=>{
  const other = {qty:0,amount:0n,fee:null};
  const result = analyze([
    fill(1,'buy'),fill(2,'sell'),fill(3,'buy'),
    fill(4,'other',{...other,reason:'corporate'}),
    fill(5,'other',{...other,reason:'corporate'}),
    fill(6,'buy',{code:otherCode}),
    fill(7,'other',{...other,code:otherCode,reason:'ignored'}),
    fill(8,'other',{...other,code:'',reason:'corporate'}),
    fill(9,'sell',{code:otherCode})
  ]);
  assert.deepEqual(result.excluded,[{code,reason:'corporate',line:4}]);
  assert.deepEqual(result.cycles.map(p=>p.lines),[[6,9]]);
  assert.deepEqual(result.open,[]);
});

test('opposite tied fills exclude the code even when the sale appears first',()=>{
  for (const first of ['buy','sell']) {
    const result=analyze([
      fill(1,first,{time:start}),
      fill(2,'buy',{time:start,code:otherCode}),
      fill(3,first==='buy'?'sell':'buy',{time:start})
    ]);
    assert.deepEqual(result.excluded,[{code,reason:'ambiguous',line:3}]);
    assert.deepEqual(result.stats,empty);
    assert.equal(result.open[0].code,otherCode);
  }
});

test('date-only and timed fills on the same Shanghai day cannot establish buy/sell order',()=>{
  const midnight = Date.parse('2025-02-10T00:00:00+08:00');
  const uncertain = analyze([
    fill(1,'buy',{time:midnight,hasTime:false}),
    fill(2,'buy',{time:start}),
    fill(3,'sell',{time:start+1000})
  ]);
  assert.deepEqual(uncertain.excluded,[{code,reason:'ambiguous',line:3}]);
  const known = analyze([
    fill(1,'buy',{time:start}),
    fill(2,'buy',{time:start}),
    fill(3,'sell',{time:midnight+day,hasTime:false,qty:200})
  ]);
  assert.deepEqual(known.excluded,[]);
  assert.equal(known.cycles.length,1);
});

test('known intraday order is valid and side ties on different days do not leak state',()=>{
  const result=analyze([
    fill(1,'buy',{time:start-day}),
    fill(2,'sell',{time:start}),
    fill(3,'buy',{time:start+60000}),
    fill(4,'sell',{time:start+day,hasTime:false})
  ]);
  assert.deepEqual(result.cycles.map(p=>p.lines),[[1,2],[3,4]]);
  assert.deepEqual(result.excluded,[]);
  assert.deepEqual(analyze([]),{cycles:[],open:[],excluded:[],stats:empty});
});
