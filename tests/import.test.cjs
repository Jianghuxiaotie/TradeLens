const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../src/import.js');
const { parse } = globalThis.TradeCSV;
const closed = 'time,symbol,side,gross\n';
const fills = 'time,symbol,side,price,qty\n';
const row = '2024-02-29,BTCUSDT,Long,5';

test('Chinese headers, BOM, quoted CRLF, escaped quotes and signed funding', () => {
  const csv = '\uFEFF"平仓时间",合约,方向,毛盈亏,手续费,资金费,备注\r\n' +
    '2024-02-29 12:30:45,ethusdt,多,0.3,0.1,-0.2,"a,b\r\n""c"""\r\n';
  assert.deepEqual(parse(csv, 'zh'), {
    trades: [{ time: Date.UTC(2024, 1, 29, 12, 30, 45), symbol: 'ETHUSDT',
      side: 'Long', gross: 0.3, fee: 0.1, funding: -0.2, net: 0 }],
    format: 'trades', duplicates: 0,
  });
});

test('UTC conversion, stable time ties, no implicit deduplication', () => {
  const csv = closed + [
    '2024-01-01T08:00:00.001+08:00,A,Long,3',
    '1704067200000,A,short,2',
    '2024-01-01,A,Long,1',
    '2024-01-01,A,Long,1',
    '1704067200,A,Long,4',
  ].join('\n');
  const { trades } = parse(csv);
  assert.deepEqual(trades.map(t => t.net), [2, 1, 1, 4, 3]);
  assert.equal(trades[0].time, 1704067200000);
  assert.equal(trades[4].time, 1704067200001);
});

test('scope IDs per symbol, skip exact copies, reject conflicts', () => {
  const csv = 'time,symbol,side,gross,trade_id\n' + row + ',01\n';
  const report = parse(csv + row + ',01\n' + row.replace('BTC', 'ETH') + ',01');
  assert.equal(report.duplicates, 1);
  assert.equal(report.trades.length, 2);
  assert.throws(() => parse(csv + row + '0,01'), /Line 3.*Conflicting/);
  assert.throws(() => parse(csv + row + ','), /Empty id/);
});

test('interleaved linear positions, partial entries, multiple rounds, exact fees', () => {
  const csv = [
    'Date(UTC),Pair,Side,Price,Quantity,Commission,Funding Fee,Fill ID',
    '2025-01-03,A,sell,12,0.3,.04,-.01,3',
    '2025-01-01,A,buy,10,0.1,.01,0,1',
    '2025-01-01,B,sell,8,1,0,.02,1',
    '2025-01-02,A,buy,11,0.2,.02,0,2',
    '2025-01-02,A,buy,11,0.2,.02,0,2',
    '2025-01-02,B,buy,7,1,0,0,2',
    '2025-01-03,A,sell,10,1,0,0,4',
    '2025-01-03,A,buy,12,.5,0,0,5',
    '2025-01-03,A,buy,14,.5,0,0,6',
  ].join('\n');
  const { trades, duplicates, format } = parse(csv);
  assert.equal(format, 'fills');
  assert.equal(duplicates, 1);
  assert.deepEqual(trades.map(t => [t.symbol, t.side, t.net]), [
    ['B', 'Short', 1.02], ['A', 'Long', .32], ['A', 'Short', -3],
  ]);
  assert.equal(trades[1].gross, .4);
  assert.equal(trades[1].time, Date.UTC(2025, 0, 3));
});

test('small residuals must never be rounded flat', () => {
  assert.throws(() => parse(fills + '2025-01-01,A,BUY,1,1\n2025-01-02,A,SELL,1,.999999999999999999'), /Unclosed/);
});

test('reject malformed input with localized physical line numbers', () => {
  assert.throws(() => parse(closed + '\n' + row + '\n2024-04-31,B,Long,4', 'zh'), /第 4 行.*日期/);
  assert.throws(() => parse(closed + '2025-01-01,A,Long,"1'), /Unclosed CSV/);
  assert.throws(() => parse(closed + '2025-01-01,A,Long,"1"oops'), /Unexpected/);
  assert.throws(() => parse(closed + row + ',extra'), /Column count/);
  assert.throws(() => parse('time,symbol,side,gross,price,qty'), /Use gross/);
  assert.throws(() => parse('time,date,symbol,side,gross'), /Duplicate/);
  assert.throws(() => parse('time,symbol,side,net'), /Missing column gross/);
  assert.throws(() => parse(closed), /No data/);
  assert.throws(() => parse(''), /Empty CSV/);
});

test('reject missing or invalid values and malformed timestamps', () => {
  for (const value of ['NaN', 'Infinity', '0x10', '1 USD', '1e309', '', '0.0000000000000000001']) {
    assert.throws(() => parse(closed + '2024-01-01,A,Long,' + value), /gross/);
  }
  for (const date of ['2025-02-29', '2023-09-03 24:00', '2024-01-01T23:60:00Z', '01/02/03']) {
    assert.throws(() => parse(closed + date + ',A,Long,1'), /date/);
  }
  assert.throws(() => parse('time,symbol,side,gross,fee\n' + row + ',-1'), /fee/);
  assert.throws(() => parse('time,symbol,side,gross,fee\n' + row + ','), /fee/);
  assert.throws(() => parse(closed + row.replace('BTCUSDT', '<b>')), /symbol/);
  assert.throws(() => parse(closed + row.replace('Long', 'BUY')), /Long/);
});

test('fills require positive quantity/price and flat-to-flat transactions', () => {
  assert.throws(() => parse(fills + '2025-01-01,A,BUY,0,1'), /price/);
  assert.throws(() => parse(fills + '2025-01-01,A,BUY,10,-1'), /qty/);
  assert.throws(() => parse(fills + '2025-01-01,A,Short,10,1'), /Buy/);
  assert.throws(() => parse(fills + '2025-01-01,A,BUY,10,1'), /Unclosed/);
  assert.throws(() => parse(fills + '2025-01-01,A,SELL,10,1\n2025-01-02,A,BUY,8,2'), /reversal/);
});
