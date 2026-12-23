'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../src/simulation.js');
require('../src/import.js');
require('../src/demo.js');
const { run } = globalThis.TradeSimulation;
const rows = (...amounts) => amounts.map(net => ({ net }));
const binary = (a, b) => Array.from({ length: 30 }, (_, i) => ({ net: i%2 ? b : a }));

test('overview and full histograms include the upper endpoint, ties and flat outcomes', () => {
  const { histogram } = globalThis.TradeSimulation;
  const { bins, p95Bin } = histogram({values:[0,0.5,1,1],p95:1});
  assert.equal(bins.at(-1), 2);
  assert.equal(p95Bin, bins.length-1);
  assert.equal(bins.reduce((sum,n)=>sum+n,0), 4);
  assert.deepEqual(histogram({values:[3,3,3],p95:3}).bins, [3]);
  assert.deepEqual(histogram({values:[2,2,4,5],p95:5}, true).bins, [2,0,1,1]);
});

test('the demo runs all 10,000 permutations and preserves its net P&L and original input', () => {
  const trades = Object.freeze(globalThis.TradeCSV.parse(globalThis.TradeDemo).trades.map(Object.freeze));
  const result = run(trades, 25000);
  assert.equal(result.method, 'shuffle');
  assert.equal(result.runs, 10000);
  assert.equal(result.horizon, trades.length);
  assert.equal(result.ending.p05, 12486.72);
  assert.equal(result.ending.p95, result.ending.p05);
  assert.equal(result.drawdown.p95.toFixed(6), '0.107793');
  assert.equal(result.streak.p95, 8);
  assert.equal(result.samplePaths.length, 32);
  assert.equal(result.pathSteps.length, 100);
  assert.equal(result.pathSteps[0], 0);
  assert.equal(result.pathSteps.at(-1), trades.length);
  assert.ok(result.pathSteps.every((x,i) => !i || x > result.pathSteps[i-1]));
  for (const path of result.samplePaths) {
    assert.equal(path.length, result.pathSteps.length);
    assert.equal(path[0], 0);
    assert.equal(path.at(-1), result.ending.p50);
  }
});

test('circular blocks wrap and the last block is truncated to the requested horizon', () => {
  const trades = rows(1,2,4,8);
  const options = { method:'block', block:3, horizon:5, runs:1, seed:12345 };
  const result = run(trades, 100, options);
  assert.deepEqual(result, run(trades, 100, options));
  // First start is 3 and second start is 1, producing [8,1,2] then [2,4].
  assert.deepEqual(result.samplePaths, [[0,8,9,11,13,17]]);
  assert.deepEqual(result.pathSteps, [0,1,2,3,4,5]);
  assert.equal(result.ending.worst, 17);
  assert.equal(result.streak.worst, 0);
  assert.equal(result.drawdown.worst, 0);
  assert.equal(run(trades, 100, { ...options, block: 8 }).block, 4);
});

test('short permutations sample without replacement and block sampling can repeat losses', () => {
  const trades = rows(-3, 10);
  const short = run(trades, 100, { horizon:1, runs:100, seed:0 });
  assert.deepEqual([...new Set(short.ending.values)], [-3,10]);
  assert.equal(short.ending.worst, -3);
  assert.equal(short.streak.worst, 1);
  assert.equal(short.ending.p05, short.ending.values[4]);
  const repeated = run(trades, 100, { method:'block', block:1, horizon:3, runs:100 });
  assert.equal(repeated.streak.worst, 3);
  assert.equal(repeated.ending.worst, -9);
  assert.equal(repeated.ending.values.at(-1), 30);
});

test('floor and ruin look at path minima, not just ending balances or peak drawdowns', () => {
  const result = run(rows(150,-100), 100, { runs:32, exposure:1.25 });
  const startWithLoss = result.samplePaths.filter(path => path[1] < 0).length / result.runs;
  assert.ok(startWithLoss > 0 && startWithLoss < 1);
  assert.equal(result.ending.p05, 62.5);
  assert.equal(result.ruinRate, startWithLoss);
  assert.equal(result.floorRate, startWithLoss);
  assert.equal(result.drawdown.worst, 1.25);
  assert.deepEqual(result.riskByExposure.map(row=>row.exposure), [0.5,1,1.25,1.5,2,3]);
  assert.equal(result.riskByExposure[0].ruinRate, 0);
  assert.equal(result.riskByExposure[0].floorRate, startWithLoss);
  assert.equal(result.riskByExposure[1].ruinRate, startWithLoss);
  assert.equal(result.riskByExposure[2].ruinRate, result.ruinRate);
  const touch = run(rows(-10), 100, {runs:1,floor:0.9});
  assert.equal(touch.floorRate, 1);
  assert.equal(touch.ruinRate, 0);
});

test('decimal loss accumulation counts equality at zero, and zero P&L interrupts a losing streak', () => {
  for (const method of ['block','shuffle']) {
    const depleted = run(Array(1000).fill({net:-0.01}), 10, {runs:3,method,floor:0});
    assert.equal(depleted.ruinRate, 1);
    assert.equal(depleted.floorRate, 1);
    assert.equal(depleted.drawdown.p50, 1);
    assert.equal(depleted.ending.p50, -10);
    assert.equal(depleted.streak.p50, 1000);
  }
  const balanced = run(rows(-1,0,-1), 100, {runs:100});
  assert.deepEqual([...new Set(balanced.streak.values)], [1,2]);
});

test('upper-tail bootstrap matches the fair coin tail and includes ties', () => {
  const sample = binary(1,-1);
  const baseline = run(sample, 100, {block:1}).significance;
  assert.equal(baseline.status, 'ok');
  assert.equal(baseline.mean, 0);
  // For 30 fair coin tosses, P(X >= 15) = 1/2 + choose(30,15) / 2^31.
  assert.ok(Math.abs(baseline.pValue - (.5 + 155117520 / 2**31)) < .02);
  const scenario = run(sample, 25, {method:'block',block:1,exposure:3,horizon:42,floor:.9});
  assert.deepEqual(scenario.significance, baseline);
  const favorable = run(binary(1,0),100,{block:1});
  assert.equal(favorable.significance.pValue, 1 / 10001);
  assert.equal(run(binary(0,-1),100,{block:1}).significance.pValue, 1);
});

test('report no p-value for small, constant, under-simulated, and block-degenerate samples', () => {
  const cases = [
    ['small',rows(1,-1,2),{}],
    ['small',binary(1,-1),{block:7}],
    ['constant',binary(1,1),{}],
    ['few-runs',binary(1,-1),{runs:198}],
    ['degenerate',binary(1,-1),{block:2}],
  ];
  for (const [status,trades,options] of cases) {
    const result = run(trades, 100, options);
    assert.equal(result.significance.status, status);
    assert.equal(result.significance.pValue, null);
  }
});

test('the work cap reduces runs only and discloses both counts', () => {
  const limited = run(rows(-1),100,{method:'block',horizon:100000,runs:500});
  assert.equal(limited.requestedRuns, 500);
  assert.equal(limited.runs, 200);
  assert.equal(limited.streak.p95, 100000);
  assert.equal(limited.ending.values.length, 200);
});

test('reject invalid cash, method, sample and numerical settings', () => {
  for (const options of [
    { runs:0 }, { runs:100001 }, { seed:1.5 }, { method:'iid' }, { exposure:0 },
    { exposure:Infinity }, { floor:1 }, { floor:-.1 }, { block:NaN }, { block:0 },
    { horizon:2 }, { method:'block',horizon:1000001 },
  ]) assert.throws(() => run(rows(1),100,options), RangeError);
  assert.throws(() => run([], 1), RangeError);
  assert.throws(() => run(rows(0), 0), RangeError);
  assert.throws(() => run(rows(NaN), 1), RangeError);
  assert.throws(() => run(rows(Number.MAX_VALUE), 1), RangeError);
});
