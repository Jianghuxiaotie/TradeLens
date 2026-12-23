const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

require('../src/okx.js');
require('../src/import.js');
const { parse } = globalThis.TradeCSV;
const sample = readFileSync(join(__dirname, '../examples/okx.csv'), 'utf8');
const metadata = '\uFEFF用户ID:EXAMPLE,\uFEFF账户类型:Main,\uFEFF时区:{"userDownloadTimeZone":"8","userTimeZone":"3"}\r\n';
const chinese = '仓位创建时间,仓位更新时间,交易产品,持仓方向,保证金币种,收益额,累计手续费,累计资金费用,强平清算费,平仓类型\r\n' +
  '\uFEFF2025-02-10 12:00:00,2025-02-11 01:30:00,BTC-USDT-SWAP,做空,USDT,25,-0.30,0.15,0,全部平仓';

test('OKX Position history uses gross Pnl and signed costs once, sorted by update time', () => {
  const { exchange, format, trades, warnings } = parse(sample);
  assert.equal(exchange, 'OKX');
  assert.equal(format, 'trades');
  assert.match(warnings[0], /UTC/);
  assert.deepEqual(trades, [
    { time: Date.UTC(2025, 1, 1, 19, 10), symbol: 'BTC-USDT-SWAP', side: 'Long',
      gross: 40, fee: 1.82, funding: -0.38, net: 37.8 },
    { time: Date.UTC(2025, 1, 2, 11, 15), symbol: 'ETH-USDT-SWAP', side: 'Short',
      gross: -10, fee: 1.08, funding: 0.10, net: -10.98 },
  ]);
});

test('OKX Chinese account metadata uses the export time zone and preserves physical lines', () => {
  const csv = metadata + '\uFEFF' + chinese;
  const result = parse(csv, 'zh');
  assert.equal(result.trades[0].time, Date.UTC(2025, 1, 10, 17, 30));
  assert.equal(result.trades[0].net, 24.85);
  assert.deepEqual(result.warnings, []);
  assert.throws(() => parse(csv.replace('全部平仓', '部分平仓'), 'zh'), /第 3 行.*全部平仓/);
  assert.throws(() => parse(csv.replace('"8"', '"unrecognized"')), /time zone/);
});

test('OKX explicit header and timestamp offsets are applied once', () => {
  const csv = sample.replace('Update Time', 'Update Time(UTC+8)');
  const data = parse(csv.replace('11:15:00', '11:15:00Z'));
  assert.equal(data.trades[0].time, Date.UTC(2025, 1, 1, 11, 10));
  assert.equal(data.trades[1].time, Date.UTC(2025, 1, 2, 11, 15));
  assert.deepEqual(data.warnings, []);
  assert.throws(() => parse(csv.replace('UTC+8', 'UTC+25')), /time zone/);
});

test('OKX rejects non-USDT perpetuals, rebates, invalid fees and ambiguous PnL', () => {
  for (const pair of [
    ['ETH-USDT-SWAP', 'ETH-USD-SWAP'], ['ETH-USDT-SWAP', 'ETH-USDT-251226'],
    ['USDT,-10', 'USDC,-10'], ['-1.08', '0.50'], ['-1.08', '-+1'], ['-1.08', ''],
    ['Close all', 'Partial close'], ['0,Close all', '-0.35,Close all'],
    ['Pnl,', 'Realized PnL,'], ['Pnl Ratio,', 'Realized PnL,'], ['Pnl Ratio,', 'Pnl,'],
    ['Funding Fee', 'Missing'], ['-0.38', ''],
  ]) assert.throws(() => parse(sample.replace(...pair)), /Line /, pair.join(' / '));
});

test('OKX snapshots fail and generic CSVs pass through untouched', () => {
  assert.throws(() => parse(chinese.replace('收益额', '标记价格')), /Position history/);
  const generic = 'time,symbol,side,gross\n2025-01-01,A,Long,1';
  assert.equal(globalThis.TradeOKX.prepare(generic), generic);
  assert.equal(parse(generic).exchange, undefined);
});
