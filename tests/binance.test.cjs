const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

require('../src/binance.js');
require('../src/import.js');
const { parse } = globalThis.TradeCSV;
const sample = readFileSync(join(__dirname, '..', 'examples', 'binance.csv'), 'utf8').trim();
const compact = [
  'Date(UTC),Pair,Side,Price,Quantity,Amount,Fee,Realized Profit',
  '2025-03-02 03:00:00,ETHUSDT,SELL,3000,0.1ETH,300USDT,0.15USDT,0USDT',
  '2025-03-02 06:00:00,ETHUSDT,BUY,3100,0.1ETH,310USDT,0.155USDT,-10USDT',
].join('\n');

test('Binance USD-M newest-first sample nets all commissions across partial exits', () => {
  const result = parse(sample);
  assert.equal(result.exchange, 'Binance');
  assert.equal(result.format, 'fills');
  assert.match(result.warnings.join(' '), /funding/i);
  assert.match(parse(sample, 'zh').warnings.join(' '), /资金费/);
  assert.deepEqual(result.trades, [{
    time: Date.UTC(2025, 3, 3, 13, 42, 11), symbol: 'BTCUSDT', side: 'Long',
    gross: 18, fee: 0.73, funding: 0, net: 17.27,
  }]);
});

test('Binance inline units are stripped only for the expected quote and base assets', () => {
  assert.deepEqual(parse(compact).trades, [{
    time: Date.UTC(2025, 2, 2, 6), symbol: 'ETHUSDT', side: 'Short',
    gross: -10, fee: 0.305, funding: 0, net: -10.305,
  }]);
  for (const mismatch of ['0.1BTC','0.1USDT']) {
    assert.throws(() => parse(compact.replace('0.1ETH', mismatch)));
  }
  assert.throws(() => parse(compact.replace('0.15USDT', '0.15')), /USDT/);
});

test('Binance rejects spot, other currencies and hedged positions', () => {
  const spot = 'Date(UTC),Pair,Side,Price,Executed,Amount,Fee\n2025-01-01,ETHUSDT,BUY,1,1,1,0';
  assert.throws(() => parse(spot), /spot/);
  assert.throws(() => parse(sample.replace(',USDT,13', ',BNB,13'), 'zh'), /第 2 行.*USDT/);
  assert.throws(() => parse(sample.replace('13.00,USDT', '13.00,USDC')), /USDT/);
  assert.throws(() => parse(sample.replaceAll('BTCUSDT', 'BTCUSD_PERP')), /USDT/);
  const hedged = sample.split(/\r?\n/).map((s,i) => s + (i ? ',LONG' : ',Position Side')).join('\n');
  assert.throws(() => parse(hedged), /one-way/);
});

test('Binance fails ambiguous execution order or inconsistent realized profit', () => {
  assert.throws(() => parse(sample.replace('09:05:00','11:16:05')), /timestamp/);
  assert.throws(() => parse(sample.replace(',13.00,',',0.00,')), /Realized profit mismatch/);
  assert.throws(() => parse(sample.replace(',0.00,',',1.00,')));
});

test('Binance never treats a repeated order number as a fill ID', () => {
  const add = label => sample.split(/\r?\n/).map((s,i) => s + ',' + (i ? i : label));
  const withOrders = add('Order ID');
  withOrders[1] = withOrders[1].replace(/,1$/, ',2');
  assert.equal(parse(withOrders.join('\n')).trades[0].fee, 0.73);
  const withTrades = add('Trade ID');
  withTrades.push(withTrades[1]);
  assert.equal(parse(withTrades.join('\n')).duplicates, 1);
});
