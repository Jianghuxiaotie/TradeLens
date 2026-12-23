const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../src/metrics.js');
require('../src/compare.js');

const { overlap, compare, valueAt, sortRows } = globalThis.TradeCompare;
const DAY = 86400000;
const ledger = (initial, closes) => ({
  initial,
  trades: closes.map(([time, net]) => ({ time, gross:net, net, fee:0, funding:0, symbol:'DEMO' })),
});
const summarize = globalThis.TradeMetrics.summarize;

test('independent bases give equal return for proportionally scaled trades', () => {
  const a = compare(ledger(100, [[0,10],[DAY,-5]]), null, summarize);
  const b = compare(ledger(500, [[0,50],[DAY,-25]]), null, summarize);
  assert.equal(a.change, .05);
  assert.equal(a.change, b.change);
  assert.equal(a.drawdown, b.drawdown);
  assert.equal(a.win, .5);
  assert.notEqual(a.net, b.net);
});

test('common UTC dates rebase from the balance before the first common day', () => {
  const a = ledger(100, [[DAY-1,100],[DAY,20],[2*DAY-1,-5],[2*DAY,-80]]);
  const b = ledger(600, [[DAY+1,60]]);
  const span = overlap([a,b]);
  assert.deepEqual(span, {start:1,end:1});
  const row = compare(a,span,summarize);
  assert.equal(row.count,2);
  assert.equal(row.opening,200);
  assert.equal(row.change,.075);
  assert.equal(row.drawdown,5/220);
  assert.deepEqual(row.points,[{day:0,value:0},{day:1,value:.075}]);
  assert.equal(valueAt(row,0),null);
  assert.equal(valueAt(row,1),.075);
  assert.equal(valueAt(row,2),null);
  assert.equal(a.trades.length,4);
});

test('daily line carries flat days but preserves each intraday drawdown in metrics', () => {
  const a = ledger(100, [[0,100],[1,-100],[3*DAY,30]]);
  const row = compare(a,null,summarize);
  assert.equal(row.drawdown,.5);
  assert.equal(valueAt(row,2),0);
  assert.equal(valueAt(row,3),.3);
  assert.equal(valueAt(row,4),null);
  const subset = compare(a,{start:2,end:5},summarize);
  assert.equal(valueAt(subset,2),0);
  assert.equal(valueAt(subset,5),.3);
  assert.equal(subset.points.at(-1).day,5);
});

test('disjoint dates, no closes and nonpositive opening balances do not fabricate returns', () => {
  const a = ledger(100, [[0,-100],[2*DAY,10]]);
  assert.equal(overlap([]),null);
  assert.equal(overlap([a,ledger(150,[[3*DAY,1]])]),null);
  const noTrades = compare(a,{start:1,end:1},summarize);
  assert.equal(noTrades.change,null);
  assert.equal(noTrades.count,0);
  const noBalance = compare(a,{start:2,end:2},summarize);
  assert.equal(noBalance.opening,0);
  assert.equal(noBalance.drawdown,null);
  assert.equal(valueAt(noBalance,2),null);
});

test('sort is stable and keeps unavailable results last in both directions', () => {
  const rows = [{change:null,account:'A'}, {change:-1,account:'C'}, {change:.2,account:'B'}];
  const names = values => values.map(r=>r.account).join('');
  assert.equal(names(sortRows(rows,'change',true)),'CBA');
  assert.equal(names(sortRows(rows,'change',false)),'BCA');
  assert.equal(names(sortRows(rows,'account',true)),'ABC');
  assert.equal(names(rows),'ACB');
});
