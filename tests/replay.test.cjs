'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { analyze, controls, candidates, compareCosts, attribution } = require('../src/replay.js');
require('../src/import.js');
require('../src/demo.js');

// Intentionally slow reference. Jump over cooldowns and restart from the
// beginning for each missed fill, independent of the optimized replay.
function replay(trades,n,k,key='net',missed=-1) {
  const take = Array(trades.length).fill(false);
  let streak = 0, total = 0;
  for (let i = 0; i < trades.length; ++i) {
    if (i === missed) continue;
    const row = trades[i];
    take[i] = true;
    total += row.net;
    streak = row[key] < 0 ? streak + 1 : 0;
    if (streak === n) {
      i += k;
      streak = 0;
    }
  }
  return { take, total };
}
function reference(trades,n,k) {
  const base = replay(trades,n,k);
  const gross = replay(trades,n,k,'gross');
  const effects = base.take.map((taken,i)=>{
    if (!taken) return null;
    const alt = replay(trades,n,k,'net',i);
    const direct = -trades[i].net;
    const delta = alt.total-base.total;
    const changed = alt.take.filter((v,j)=>j>i && v!==base.take[j]).length;
    return {direct,delta,changed,downstream:delta-direct};
  });
  return {base,gross,effects};
}

function close(actual, expected, label) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < 1e-8,
    label + ' expected ' + expected + ', received ' + actual);
}

function check(trades,n,k) {
  const expected = reference(trades,n,k);
  const actual = analyze(trades,n,k);
  const label = 'n=' + n + ', k=' + k + ', length=' + trades.length;
  for (const key of ['base','gross']) {
    assert.deepEqual(actual[key].take,expected[key].take,label + ' ' + key);
    close(actual[key].total,expected[key].total,label + ' ' + key);
  }
  assert.equal(actual.effects.length,trades.length);
  for (const [i, effect] of expected.effects.entries()) {
    const result = actual.effects[i];
    const name = label + ', i=' + i;
    if (!effect) {
      assert.equal(result,null,name);
      continue;
    }
    assert.equal(result.changed,effect.changed,name);
    for (const field of ['direct','downstream','delta']) {
      close(result[field],effect[field],name + ' ' + field);
    }
  }
  return actual;
}

test('missing a win preserves the previous losing streak, unlike a flat close',()=>{
  const trades = [-2,7,-3,5,0,-1,-2,9].map(net=>({net,gross:net}));
  const {effects} = check(trades,2,1);
  assert.equal(effects[1].changed,1);
  close(effects[1].delta,-12,'missed win and skipped following winner');
  assert.equal(effects[7],null);
  trades[1] = {net:0,gross:0};
  close(check(trades,2,1).effects[1].downstream,-5,'missing a flat close');
});

test('gross triggers use net cash, and a cooldown can extend beyond the sample',()=>{
  const {base,gross} = check([{net:-.01,gross:.1},{net:-1,gross:-.9},{net:5,gross:6}],2,5);
  assert.deepEqual(base.take,[true,true,false]);
  assert.deepEqual(gross.take,[true,true,true]);
  close(gross.total,3.99,'gross trigger net settlement');
});

test('all 20 parameter pairs agree with full replay on small deterministic samples',()=>{
  let seed = 573;
  function draw() {
    seed = (48271*seed)%2147483647;
    return seed;
  }
  const samples = [Array(21).fill({net:-1,gross:-1})];
  for (const length of [1,2,5,9,18,31,48]) {
    samples.push(Array.from({length},()=>{
      const gross = draw()%13-7;
      return {gross:gross/100, net:(gross-draw()%3)/100};
    }));
  }
  for (const trades of samples) {
    for (let n=1;n<=4;n++) for (let k=1;k<=5;k++) check(trades,n,k);
  }
});

test('demo trade 148 saves a loss but reverses sign after four later decisions change',()=>{
  const {trades} = globalThis.TradeCSV.parse(globalThis.TradeDemo);
  const {base,gross,effects} = check(trades,2,1);
  assert.equal(base.take.filter(Boolean).length,231);
  close(base.total,12662.41,'net trigger');
  close(gross.total,12157.84,'gross trigger');
  const miss = effects[147];
  close(miss.direct,327.07,'avoided loss');
  close(miss.downstream,-889.01,'later decisions');
  close(miss.delta,-561.94,'net impact');
  assert.equal(miss.changed,4);
  assert.equal(effects.filter(e=>e && e.changed>0).length,64);
  assert.equal(effects.filter(e=>e && e.direct*e.delta<0).length,25);
});

test('same-count controls distinguish peak-to-trough cash losses from lower profit',()=>{
  const {trades}=globalThis.TradeCSV.parse(globalThis.TradeDemo);
  const {base,effects}=analyze(trades,2,1);
  const out=controls(trades,base);
  close(effects[146].delta,-665.52,'first largest ripple');
  close(out.depth,2712.99,'all trades drawdown');
  close(out.baseDepth,1617.89,'paused drawdown');
  close(out.uniform,12486.72*231/255,'uniform mean');
  assert.equal(out.shifted.length,254);
  assert.equal(out.shifted.filter(v=>v>base.total).length,35);
  const simple=[3,-7,10].map(net=>({net,gross:net}));
  const check=controls(simple,analyze(simple,1,1).base);
  assert.deepEqual(check.shifted,[3,13]);
  assert.equal(check.betterBoth,1);
});

test('cost attribution distinguishes a loss classification from a different action',()=>{
  const trades=[{net:-0.001,gross:0.1},{net:-2,gross:-2},{net:0,gross:2}];
  const {base,gross}=analyze(trades,2,1);
  assert.deepEqual(compareCosts(trades,base,gross),{indices:[0,1,2],lossesChanged:1,decisionsChanged:1});
  assert.equal(candidates(analyze([{net:0,gross:0}],1,1).effects).strongest,0);
});

test('one pause spanning a quarter boundary contributes to both periods',()=>{
  const trades=[-3,-5,2,0,-6,1].map((net,i)=>({time:Date.UTC(2025,2,30+i),gross:net,net}));
  const {base}=analyze(trades,1,2);
  const periods=attribution(trades,base);
  assert.equal(periods.events,2);
  assert.equal(periods.benefits,1);
  assert.deepEqual(periods.best,{start:1,end:2,impact:3});
  assert.deepEqual(periods.quarters,[
    {quarter:'2025 Q1',skipped:1,saved:5,missed:0},
    {quarter:'2025 Q2',skipped:2,saved:0,missed:3},
  ]);
});

test('empty inputs and out-of-range rule lengths fail before simulation',()=>{
  assert.throws(()=>analyze([],1,1),TypeError);
  assert.throws(()=>analyze([{net:0,gross:0}],5,1),RangeError);
  assert.throws(()=>analyze([{net:0,gross:0}],2,0),RangeError);
  assert.throws(()=>analyze([{net:NaN,gross:1}],2,1),TypeError);
});
