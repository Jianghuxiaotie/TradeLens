'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../src/metrics.js');
const { summarize, monteCarlo } = globalThis.TradeMetrics;

function rows(amounts) {
  return amounts.map((net, time) => ({
    time, symbol: 'AAA', side: 'Long', gross: net + 3, fee: 2, funding: -1, net,
  }));
}

test('performance uses net results including signed funding and counts flats in the denominator', () => {
  const s = summarize(rows([-10, -10, 20, 25, 0, -5]), 100);
  assert.deepEqual([s.net, s.gross, s.fee, s.funding], [20, 38, 12, -6]);
  assert.deepEqual([s.wins, s.losses, s.winRate, s.expectancy], [2, 3, 2 / 6, 20 / 6]);
  assert.equal(s.profitFactor, 45 / 25);
  assert.equal(s.payoff, (45 / 2) / (25 / 3));
  assert.equal(s.longestLossStreak, 2);
  assert.equal(s.withoutTop5, -25);
});

test('peak starts at initial balance and resets on a new high', () => {
  const s = summarize(rows([-20, 45, -5]), 100);
  assert.equal(s.maxDrawdown, 0.2);
  assert.deepEqual(s.curve, [
    { time: 0, balance: 80, drawdown: 0.2 },
    { time: 1, balance: 125, drawdown: 0 },
    { time: 2, balance: 120, drawdown: 0.04 },
  ]);
});

test('symbol counts sort by frequency, ties keep first appearance', () => {
  const trades = rows([30, -3, -5, 12]);
  trades[0].symbol = 'CCC';
  trades[2].symbol = 'BBB';
  assert.deepEqual(summarize(trades, 100).bySymbol, [
    { symbol: 'AAA', net: 9, count: 2 },
    { symbol: 'CCC', net: 30, count: 1 },
    { symbol: 'BBB', net: -5, count: 1 },
  ]);
});

test('removal takes only the largest five winners, break-even interrupts losses', () => {
  const s = summarize(rows([5, 1, 7, 4, 4, 6, -5, 0, -5]), 100);
  assert.equal(s.withoutTop5, -9);
  assert.equal(s.longestLossStreak, 1);
});

test('undefined ratios stay null and all losses survive removal', () => {
  const empty = summarize([], 100);
  assert.deepEqual([empty.winRate, empty.expectancy, empty.payoff, empty.profitFactor],
    [null, null, null, null]);
  const wins = summarize(rows([1, 3]), 100);
  assert.deepEqual([wins.profitFactor, wins.payoff, wins.maxDrawdown], [null, null, 0]);
  const losses = summarize(rows([-1, -3]), 100);
  assert.deepEqual([losses.profitFactor, losses.payoff, losses.withoutTop5], [0, null, -4]);
});

test('fixed cash permutations preserve amounts and never mutate inputs', () => {
  const trades = Object.freeze(rows([100, -50]).map(t => Object.freeze(t)));
  const result = monteCarlo(trades, 100);
  assert.deepEqual(result, monteCarlo(trades, 100, 1000, 42));
  assert.equal(result.runs, 1000);
  // The two possible orders draw down 50/200 and 50/100.
  assert.ok([0.25, 0.5].includes(result.p50));
  assert.equal(result.p95, 0.5);
  assert.equal(result.worst, 0.5);
  assert.equal(summarize(trades, 100).maxDrawdown, 0.25);
});

test('permutation quantiles are reproducible, ordered, and include underwater balances', () => {
  const trades = rows([-15, 10, 25, -20, 5]);
  const result = monteCarlo(trades, 50, 50, 0);
  assert.deepEqual(result, monteCarlo(trades, 50, 50, 0));
  assert.ok(result.p50 < result.p95 && result.p95 <= result.worst);
  assert.deepEqual(monteCarlo(rows([-150]), 100, 1), {
    p50: 1.5, p95: 1.5, worst: 1.5, runs: 1,
  });
  assert.deepEqual(monteCarlo([], 100), { p50: null, p95: null, worst: null, runs: 0 });
});

test('simulation reports the capped run count', () => {
  const trades = new Array(10_000).fill({ net: 1 });
  assert.deepEqual(monteCarlo(trades, 100), { p50: 0, p95: 0, worst: 0, runs: 500 });
});

test('invalid starting balances and run counts are rejected', () => {
  for (const invalid of [NaN, Infinity, -1, 0]) {
    assert.throws(() => summarize([], invalid), RangeError);
    assert.throws(() => monteCarlo([], invalid), RangeError);
    assert.throws(() => monteCarlo([], 100, invalid), RangeError);
  }
});
