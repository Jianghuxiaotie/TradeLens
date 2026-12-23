const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

require('../src/bybit.js');
require('../src/import.js');
const { parse } = globalThis.TradeCSV;
const positions = readFileSync(join(__dirname, '..', 'examples', 'bybit.csv'), 'utf8');
const orders = 'Market,Order Quantity,Entry Price,Exit Price,Trade Type,Realized P&L,Trade time\n';
const legacy = 'Contracts,Closing Direction,Qty,Entry Price,Exit Price,Closed P&L,Exit Type,Trade Time(UTC+0),,Create Time\n';

test('Bybit position sample preserves net and attributes both fees and signed funding', () => {
  const report = parse(positions);
  assert.equal(report.format, 'trades');
  assert.equal(report.exchange, 'Bybit');
  assert.equal(report.netOnly, false);
  assert.deepEqual(report.trades, [
    { time: Date.UTC(2025, 3, 1, 17, 20), symbol: 'BTCUSDT', side: 'Long',
      gross: 20, fee: 1.61, funding: -0.40, net: 17.99 },
    { time: Date.UTC(2025, 3, 4, 4), symbol: 'ETHUSDT', side: 'Short',
      gross: -10, fee: 2.41, funding: 0.05, net: -12.36 },
  ]);
});

test('Bybit small amounts and timestamps keep precision, including zero exponent notation', () => {
  const csv = 'Market,Quantity,Direction,avgEntryPrice,avgExitPrice,Realized P&L,Opening Fee,Closing Fee,Funding Fee,Close Time\n' +
    'ALTUSDT,1,Long,1,1.00000004,1.5E-8,1E-8,1.5E-8,0E-8,9:18:35 2025-01-31';
  const [trade] = parse(csv).trades;
  assert.equal(trade.time, Date.UTC(2025, 0, 31, 9, 18, 35));
  assert.equal(trade.net, 1.5e-8);
  assert.equal(trade.gross, 4e-8);
  assert.equal(trade.fee, 2.5e-8);
  assert.equal(trade.funding, 0);
});

test('Bybit legacy closing orders point in the opposite direction to the position', () => {
  const report = parse(legacy +
    'ADAUSDT,Sell,10,4,3,-11.05,Trade,2025-07-01 17:10:00,,2025-07-01\n' +
    'ADAUSDT,Buy,20,4,3,18.23,Trade,2025-08-11 09:00:00,,2025-08-11');
  assert.equal(report.netOnly, true);
  assert.match(report.warnings.join(' '), /Only net/);
  assert.deepEqual(report.trades.map(t => [t.side, t.net]), [['Long', -11.05], ['Short', 18.23]]);
});

test('Bybit Trade Type supports explicit sides, flags partial fee information, rejects ambiguous rows', () => {
  const data = 'ETHUSDT,0.5,3400,3410,Close Short,-6.23,05:32 2025-02-17';
  const report = parse(orders.replace('\n', ',Opening Fee\n') + data + ',1.05', 'zh');
  assert.equal(report.netOnly, true);
  assert.match(report.warnings.join(' '), /费用明细不完整/);
  assert.equal(report.trades[0].side, 'Short');
  assert.equal(report.trades[0].net, -6.23);
  assert.throws(() => parse(orders + data.replace('Close Short', 'Trade')), /Line 2.*side/);
  assert.throws(() => parse(positions.replace(',Long,', ',Buy,'), 'zh'), /第 2 行.*多空方向/);
});

test('Bybit refuses unsupported instruments, fee assets and malformed costs', () => {
  assert.throws(() => parse(positions.replace('ETHUSDT', 'ETHUSDC')), /Line 3.*USDT/);
  assert.throws(() => parse(positions.replace('""USDT""', '""USDC""')), /Line 2.*fee breakdown/);
  assert.throws(() => parse(positions.replace(',0.81,', ',-0.81,')), /Line 2.*closingFee/);
  assert.throws(() => parse(positions.replace(',0.40,', ',--0.40,')), /Line 2.*Funding Fee/);
  assert.throws(() => parse(positions.replace(',17.99,', ',,')), /Line 2.*net/);
  assert.throws(() => parse(positions.replace('Close Time', 'Closing Fee')), /Duplicate Bybit/);
  assert.throws(() => parse(positions.replace('Close Time', 'Close Date')), /Closed Positions/);
});
