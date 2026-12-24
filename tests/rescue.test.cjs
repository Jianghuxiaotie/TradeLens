'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../src/metrics.js');
require('../src/compare.js');
require('../src/rescue.js');

const {analyze}=globalThis.TradeRescue;
const ledger=(rows,initial=100)=>({initial,trades:rows.map(([day,net])=>({
  time:day*86400000,net,gross:net,symbol:'TEST',fee:0,funding:0
}))});
const near=(value,target)=>assert.ok(Math.abs(value-target)<1e-10,value+' vs '+target);

test('drawdown windows use the last high, first low and first recovery at the high',()=>{
  const a=ledger([[0,20],[1,-30],[2,0],[3,30],[4,-10]]);
  const b=ledger([[0,0],[1,10],[2,-30],[3,0],[4,-5]],200);
  const {episodes,paths,helped,hurt}=analyze(a,b);
  assert.equal(helped,1);
  assert.equal(hurt,1);
  assert.deepEqual(episodes.map(e=>[e.peak,e.trough,e.recovery]),[[0,1,3],[3,4,null]]);
  near(episodes[0].a,-.30);
  near(episodes[0].b,.05);
  near(episodes[0].mix,-.125);
  near(episodes[0].depth,.25);
  near(paths.primary.depth,30/120);
  near(paths.cash.depth,15/110);
  near(paths.mix.depth,20/110);
});

test('a B-only close can set the highest portfolio drawdown and affect attribution',()=>{
  const a=ledger([[0,0],[4,-10],[5,10]]);
  const b=ledger([[0,0],[1,100],[3,-100],[4,10],[5,-10]]);
  const result=analyze(a,b);
  near(result.paths.mix.depth,.5/1.5);
  assert.equal(result.episodes[0].peak,3);
  near(result.episodes[0].mix,0);
  assert.equal(result.episodes[0].recovery,5);
});

test('use only common dates and normalize each ledger after all earlier closes',()=>{
  const a=ledger([[0,100],[1,-10],[2,-15],[3,-70]]);
  const b=ledger([[1,15],[2,5]],400);
  const result=analyze(a,b);
  assert.deepEqual(result.period,{start:1,end:2});
  assert.equal(result.episodes[0].peak,0);
  near(result.episodes[0].a,-.125);
  near(result.episodes[0].b,.05);
  near(result.paths.primary.depth,.125);
  near(result.paths.mix.depth,.0375);
});

test('intraday dips disappear from daily balances, even with long gaps',()=>{
  const a=ledger([[0,40],[.99,-40],[2000000,.1]]);
  const b=ledger([[0,0],[2000000,0]]);
  const result=analyze(a,b);
  assert.deepEqual(result.episodes,[]);
  assert.equal(result.paths.primary.depth,0);
  assert.equal(result.paths.mix.depth,0);
});

test('nonoverlap, empty overlap and exhausted balances are explicit',()=>{
  const b=ledger([[1,10],[2,5]]);
  assert.equal(analyze(ledger([[0,1]]),b).error,'disjoint');
  assert.equal(analyze(ledger([[0,1],[4,1]]),b).error,'empty');
  assert.equal(analyze(ledger([[0,-100],[2,1]]),b).error,'opening');
  assert.equal(analyze(ledger([[1,-101],[2,1]]),b).depleted,true);
});

test('synthetic companion cannot disguise a drawdown by reducing exposure',()=>{
  require('../src/import.js');
  require('../src/demo.js');
  require('../src/reports.js');
  const [a,b]=globalThis.TradeReports.create(globalThis.TradeCSV.parse(globalThis.TradeDemo)).list();
  const {episodes,helped,hurt,paths}=analyze(a,b);
  assert.deepEqual([episodes.length,helped,hurt],[35,0,35]);
  assert.deepEqual([paths.primary,paths.cash,paths.mix].map(p=>(p.depth*100).toFixed(2)),['8.28','4.70','8.88']);
});
