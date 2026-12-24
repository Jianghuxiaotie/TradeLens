'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
require('../src/import.js');
require('../src/missed.js');
const {analyze,sampleSignals,sampleExecutions}=globalThis.TradeMissed;
const example=name=>fs.readFileSync(path.join(__dirname,'../examples',name+'.csv'),'utf8').trim().replace(/\r\n/g,'\n');
const header='id,signal_time,symbol,side,sim_net\n';

test('synthetic files match offline copies, omit partial and unresolved outcomes',()=>{
  assert.equal(example('signals'),sampleSignals);
  assert.equal(example('executions'),sampleExecutions);
  const d=analyze(sampleSignals,sampleExecutions);
  assert.deepEqual(d.counts,{filled:9,missed:3,partial:1,unpaired:1});
  assert.deepEqual([d.total,d.kept,d.missed,d.random,d.stratified],[470,100,370,352.5,425]);
  assert.equal(d.orphans[0].id,'X01');
  assert.equal(d.comparableMisses,3);
});

test('group by UTC signal month, symbol and direction, with case-sensitive IDs',()=>{
  const s=header+'A,2025-02-01T01:00+02:00,btc,long,100\nb,2025-01-03,BTC,Long,-20\n'+
    'a,2025-02-01,BTC,Long,20\nc,2025-01-01,BTC,Short,50\nd,2025-01-02,ETH,Long,10';
  const d=analyze(s,'status,id\nmissed,A\nfilled,b\nfilled,a\nfilled,c\nfilled,d');
  assert.equal(d.groups,4);
  assert.equal(d.kept,60);
  assert.equal(d.random,128);
  assert.equal(d.stratified,120);
  assert.equal(d.signals.find(x=>x.id==='A').executionLine,2);
});

test('unknown, partial or absent ID is never a confirmed miss',()=>{
  const d=analyze(sampleSignals,'id,status\nX01,missed\nS01,partial');
  assert.equal(d.counts.unpaired,13);
  assert.equal(d.counts.missed,0);
  assert.equal(d.orphans.length,1);
  assert.deepEqual([d.total,d.kept,d.random,d.stratified],[null,null,null,null]);
  assert.equal(analyze(sampleSignals,'id,status').n,0);
});

test('all filled or all missed has no mixed group and cancellation remains exact',()=>{
  const s=header+'A,2025-01-01,BTC,Long,0.1\nB,2025-01-02,BTC,Long,0.2\nC,2025-01-03,BTC,Long,-0.3';
  for(const state of ['filled','missed']) {
    const d=analyze(s,'id,status\nA,'+state+'\nB,'+state+'\nC,'+state);
    assert.equal(d.mixed,0);
    assert.deepEqual([d.total,d.random,d.kept,d.stratified],[0,0,0,0]);
  }
});

test('reject duplicate IDs, invalid records and ambiguous status with line numbers',()=>{
  for(const broken of ['S01,2025-04-01,BTC,Long,42','X,2025-02-30,BTC,Long,2','Y,2025-04-01,BTC,Long,',
    'Y,2025-04-01,BTC,Long,1e4','Y,2025-04-01,BTC,BUY,1','Y,2025-04-01,<b>,Long,1']) {
    assert.throws(()=>analyze(sampleSignals+'\n'+broken,sampleExecutions),/Line 16/);
  }
  assert.throws(()=>analyze(sampleSignals,'id,status\nA,filled\nA,missed'),/Line 3/);
  assert.throws(()=>analyze(sampleSignals,'id,status\nA,unknown','zh'),/第 2 行/);
  assert.throws(()=>analyze(sampleSignals,'id,id\nA,missed'),/Line 1/);
});
