const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
require('../src/binance.js');
require('../src/okx.js');
require('../src/bybit.js');
require('../src/import.js');
const { parse } = globalThis.TradeCSV;
const sample = name => readFileSync(join(__dirname, '../examples', name+'.csv'), 'utf8').trim();
const trades = sample('binance'), funding = sample('binance-funding');

test('all five layouts coexist and only one supplemental statement is allowed', () => {
  for (const [file,exchange] of [['okx','OKX'],['bybit','Bybit'],['binance','Binance'],['demo',undefined],['fills',undefined]]) {
    assert.equal(parse(sample(file)).exchange,exchange);
    assert.throws(()=>parse(sample(file),'en',trades));
    if (file!=='binance') assert.throws(()=>parse(sample(file),'en',funding));
  }
  assert.throws(()=>parse(funding));
  assert.throws(()=>parse(funding,'zh',funding));
});

test('funding is counted once, commissions are ignored in the second file, either order works', () => {
  const report = parse(trades,'en',funding);
  assert.equal(report.trades[0].net,17);
  assert.equal(report.trades[0].funding,-0.27);
  assert.equal(report.trades[0].fee,0.73);
  assert.equal(report.fundingMissing,false);
  assert.equal(parse(trades).fundingMissing,true);
  assert.deepEqual(report,parse(funding,'en',trades));
  const positive = funding.replace('Date(UTC)','Time').replace('FUNDING_FEE','Funding Fee').replace('-0.27','0.27');
  assert.equal(parse(trades.replace('Date(UTC)','Time(UTC)'),'zh',positive).trades[0].net,17.54);
});

test('payments require a unique, open position and a valid record', () => {
  for (const [from,to] of [
    ['10:00:00','09:05:00'],['10:00:00','13:42:11'],['10:00:00','08:50:10'],
    ['10:00:00','15:30:10'],['BTCUSDT','ETHUSDT'],['FUNDING_FEE','TRANSFER'],
    ['-0.27',''],['-0.27','na'],['USDT,','USDC,'],['510002',''],['Transaction ID','Other'],
  ]) assert.throws(()=>parse(trades,'en',funding.replace(from,to)),/Line /,from+' '+to);
});

test('duplicate funding ids must agree, multiple independent payments add up', () => {
  const copy = funding+'\n'+funding.split(/\r?\n/)[1];
  const once = parse(trades,'en',copy);
  assert.equal(once.duplicates,1);
  assert.equal(once.trades[0].net,17);
  assert.throws(()=>parse(trades,'zh',copy.replace('-0.27','-0.1')),/冲突/);
  assert.equal(parse(trades,'en',copy.replace('510002','another')).trades[0].net,16.73);
});
