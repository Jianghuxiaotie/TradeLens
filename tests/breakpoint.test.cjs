'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../src/breakpoint.js');
require('../src/import.js');
require('../src/demo.js');
require('../src/metrics.js');
const { analyze } = globalThis.TradeBreakpoint;
const rows = (...amounts) => amounts.map(net => ({ net, fee: 0 }));

test('concentration divides by winning amounts only, even if the entire sample lost money', () => {
  const sample=analyze(rows(2,8,-15,0));
  assert.equal(sample.share(1),.8);
  assert.equal(sample.share(2),1);
  assert.equal(sample.share(0),0);
  assert.equal(analyze(rows(-1,0)).share(0),null);
});

test('the demo crosses at 26, with the legacy top-five result preserved', () => {
  const { trades } = globalThis.TradeCSV.parse(globalThis.TradeDemo);
  const baseline = analyze(trades);
  const doubled = analyze(trades, 2);
  const report = globalThis.TradeMetrics.summarize(trades, 25000);
  assert.equal(baseline.at(5).remaining.toFixed(2), report.withoutTop5.toFixed(2));
  assert.equal(baseline.feeTotal, 1259.04);
  assert.equal(baseline.total, 12486.72);
  assert.equal(baseline.feeLimit, 1 + 12486.72 / 1259.04);
  assert.equal(baseline.winners, 150);
  assert.equal(baseline.threshold, 26);
  assert.equal(baseline.at(25).remaining, 372.12);
  assert.deepEqual(baseline.at(26), { remaining: -31.4, randomMean: 6616.5648, removed: 12518.12 });
  assert.equal(doubled.feeLimit, baseline.feeLimit);
  assert.equal(doubled.total, 11227.68);
  assert.equal(doubled.winners, 148);
  assert.equal(doubled.threshold, 24);
  assert.equal(doubled.at(23).remaining, 41.64);
  assert.equal(doubled.at(24).remaining, -366.54);
});

test('uniformly omitting any two winners agrees with enumerating all pairs', () => {
  const a = analyze(rows(10, -7, 0, 4, 4));
  assert.deepEqual(a.order, [0, 3, 4]);
  assert.equal(a.threshold, 2);
  assert.deepEqual(a.at(0), { remaining: 11, randomMean: 11, removed: 0 });
  // The three pairs leave 4 - 7, 4 - 7 and 10 - 7 respectively.
  assert.deepEqual(a.at(2), { remaining: -3, randomMean: -1, removed: 14 });
  assert.deepEqual(a.at(3), { remaining: -7, randomMean: -7, removed: 18 });
  assert.equal(a.feeLimit, null);
});

test('fees change winner membership, rank, and the operating point without changing the ledger', () => {
  const trades = Object.freeze([
    { net: 10, fee: 5 }, { net: 9, fee: 1 }, { net: 1, fee: 2 }, { net: -2, fee: 1 },
  ].map(row => Object.freeze(row)));
  const baseline = analyze(trades);
  assert.deepEqual(baseline.order, [0, 1, 2]);
  assert.equal(baseline.feeLimit, 3);
  assert.equal(analyze(trades, 3).threshold, 0);
  assert.equal(analyze(trades, 0).total, 27);
  const doubled = analyze(trades, 2);
  assert.deepEqual(doubled.order, [1, 0]);
  assert.deepEqual(doubled.at(1), { remaining: 1, removed: 8, randomMean: 2.5 });
  assert.equal(doubled.threshold, 2);
});

test('decimal cancellation never delays a threshold or creates a spurious winner', () => {
  const a = analyze(rows(0.5, 0.1, 0.2, -0.3));
  assert.equal(a.threshold, 1);
  assert.equal(a.at(1).remaining, 0);
  assert.equal(analyze([{ net: 0.03, fee: 0.3 }], 1.1).winners, 0);
  const b = analyze(rows(1e21, 1.5e-9, -1e-9));
  assert.equal(b.threshold, 2);
  assert.equal(b.at(1).remaining, 5e-10);
});

test('all wins, no wins, flat, losing and empty samples have defined endpoints', () => {
  const positive = analyze(rows(2, 1, 0));
  assert.equal(positive.threshold, 2);
  assert.deepEqual(positive.at(2), { remaining: 0, randomMean: 0, removed: 3 });
  for (const trades of [[], rows(0), rows(-3), rows(1, -1), [{ net: -1, fee: 3 }]]) {
    const a = analyze(trades);
    assert.equal(a.threshold, 0);
    assert.equal(a.feeLimit, null);
    assert.equal(a.at(0).randomMean, a.total);
  }
});

test('invalid ledger entries, fee multipliers and omission counts are rejected', () => {
  assert.throws(() => analyze(null), TypeError);
  for (const value of [NaN, Infinity, -1, '1']) {
    assert.throws(() => analyze([], value), RangeError);
    assert.throws(() => analyze([{ net: 1, fee: value }]), RangeError);
  }
  assert.throws(() => analyze([{ net: Infinity, fee: 1 }]), RangeError);
  const a = analyze(rows(-5, 2));
  for (const k of [-1, 0.5, 2, NaN]) assert.throws(() => a.at(k), RangeError);
});
