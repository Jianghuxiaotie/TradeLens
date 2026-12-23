const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

require('../src/import.js');
require('../src/metrics.js');
require('../src/demo.js');

function sample(name) {
  return readFileSync(join(__dirname, '..', 'examples', name), 'utf8').replaceAll('\r\n', '\n');
}

test('the downloadable demo reproduces the offline report and README figures', () => {
  const csv = sample('demo.csv');
  assert.equal(csv, globalThis.TradeDemo);
  const { trades, duplicates } = globalThis.TradeCSV.parse(csv);
  const report = globalThis.TradeMetrics.summarize(trades, 25000);
  assert.equal(duplicates, 0);
  assert.equal(trades.length, 255);
  assert.equal(report.net.toFixed(2), '12486.72');
  assert.equal(report.withoutTop5.toFixed(2), '9491.62');
  assert.equal((report.maxDrawdown * 100).toFixed(2), '8.28');
  assert.equal(report.wins, 150);
});

test('the fills template settles both partial exits and the short', () => {
  const { trades } = globalThis.TradeCSV.parse(sample('fills.csv'));
  const report = globalThis.TradeMetrics.summarize(trades, 25000);
  assert.deepEqual(trades.map(t => t.side), ['Long', 'Short']);
  assert.equal(report.gross.toFixed(2), '75.00');
  assert.equal(report.fee.toFixed(2), '21.77');
  assert.equal(report.funding.toFixed(2), '-0.90');
  assert.equal(report.net.toFixed(2), '52.33');
});
