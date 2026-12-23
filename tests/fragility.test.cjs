'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../src/breakpoint.js');
require('../src/simulation.js');
require('../src/fragility.js');
require('../src/import.js');
require('../src/demo.js');
const { analyze } = globalThis.TradeFragility;
const rows = (...amounts) => amounts.map(net => ({ net, fee: 0 }));

test('the synthetic overview matches the breakpoint and default block stress test', () => {
  const { trades } = globalThis.TradeCSV.parse(globalThis.TradeDemo);
  const { breakpoint, simulation, doubled } = analyze(trades, 25000);
  assert.equal(breakpoint.threshold, 26);
  assert.equal(breakpoint.at(26).remaining, -31.4);
  assert.equal(simulation.runs, 10000);
  assert.equal(simulation.method, 'block');
  assert.equal(simulation.block, 5);
  assert.equal(simulation.exposure, 1);
  assert.equal(simulation.floor, 0.9);
  assert.equal(simulation.drawdown.p95.toFixed(4), '0.1316');
  assert.equal(simulation.floorRate, 0.0242);
  assert.equal(doubled.exposure, 2);
  assert.equal(doubled.floorRate, 0.1496);
});

test('flat and losing periods need no omitted winners, even with profitable trades', () => {
  for (const trades of [rows(0), rows(5, -5), rows(1, -6, 2, 0)]) {
    const { breakpoint, simulation } = analyze(trades, 100);
    assert.equal(breakpoint.threshold, 0);
    assert.ok(breakpoint.at(0).remaining <= 0);
    assert.equal(simulation.block, 1);
    assert.equal(simulation.significance.pValue, null);
  }
});

test('the same loss reaches the 90% floor at double size or half the opening balance', () => {
  const trades = rows(-5);
  const full = analyze(trades, 100);
  assert.equal(full.simulation.floorRate, 0);
  assert.equal(full.doubled.floorRate, 1);
  assert.equal(analyze(trades, 50).simulation.floorRate, 1);
  assert.equal(analyze(trades, 100).simulation.floorRate, 0);
});

test('fresh copies of the same trades reproduce the same sampled paths', () => {
  const sample = () => analyze(rows(7, -2, -6, 10, -1, 3), 100);
  const first = sample();
  const second = sample();
  assert.deepEqual(first.simulation.samplePaths, second.simulation.samplePaths);
  assert.deepEqual(first.doubled, second.doubled);
});
