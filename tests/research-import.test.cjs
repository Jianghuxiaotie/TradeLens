'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
require('../src/binance.js');
require('../src/okx.js');
require('../src/bybit.js');
require('../src/import.js');
const {parse,timestamp,columnsOf}=globalThis.TradeCSV;
const example=name=>fs.readFileSync(path.join(__dirname,'../examples',name+'.csv'),'utf8');
const audit=csv=>parse(csv,'en',undefined,{audit:true});
const timing=csv=>parse(csv,'en',undefined,{timing:true});
const header='time,symbol,side,gross,id,entry_time,fee,funding\n';
const first='2024-03-01T00:00Z,ethusdt,Short,0.3,0001,2024-03-01T01:00+02:00,.1,-.2';

test('timing adds open data only, audit also preserves exact IDs and marks available cost columns',()=>{
  const csv=header+first;
  const plain=parse(csv);
  const entryTime=Date.UTC(2024,1,29,23);
  assert.equal(plain.trades[0].net,0);
  assert.ok(!('entryTime' in plain.trades[0]) && !('id' in plain.trades[0]));
  assert.deepEqual(timing(csv).trades,[{...plain.trades[0],entryTime}]);
  const report=audit(csv);
  assert.deepEqual(report.trades,[{...plain.trades[0],entryTime,id:'0001',netUnits:'0'}]);
  assert.deepEqual(report.audit,{hasFee:true,hasFunding:true,hasId:true,hasEntry:true});
  assert.deepEqual(parse(csv,'en',undefined,{audit:true,timing:true}),report);
});

test('audit retains exact 18-place net settlement units in close order',()=>{
  const csv=header+'2025-01-02,B,Short,1,b,,1,-0.000000000000000001\n'+
    '2025-01-01,A,Long,1.000000000000000001,a,,0,0';
  const report=audit(csv);
  assert.deepEqual(report.trades.map(r=>[r.id,r.netUnits]),[['a','1000000000000000001'],['b','-1']]);
});

test('audit distinguishes omitted columns from explicitly provided zeros and blank entry times',()=>{
  const ledger='time,symbol,side,gross\n2024-02-29,X,Long,7';
  const missing=audit(ledger);
  assert.deepEqual(missing.audit,{hasFee:false,hasFunding:false,hasId:false,hasEntry:false});
  assert.deepEqual(missing.trades.map(t=>[t.id,t.entryTime,t.fee,t.funding]),[[null,null,0,0]]);
  const explicit=audit('平仓时间,品种,方向,毛盈亏,成交编号,开仓时间,手续费,资金费\n2024-02-29,X,多,7,a,,0,0');
  assert.deepEqual(explicit.audit,{hasFee:true,hasFunding:true,hasId:true,hasEntry:true});
  assert.equal(explicit.trades[0].entryTime,null);
  assert.equal(explicit.trades[0].id,'a');
  const one=audit('time,symbol,side,gross,fee\n2024-02-29,X,Long,7,0');
  assert.equal(one.audit.hasFee,true);
  assert.equal(one.audit.hasFunding,false);
});

test('entry time aliases allow simultaneous open and close but reject impossible or later entries',()=>{
  for (const key of ['entryTime','entry_time','Open Time','开仓日期','入场时间']) {
    const csv=header.replace('entry_time',key)+first.replace('01:00+02:00','02:00+02:00');
    const trade=timing(csv).trades[0];
    assert.equal(trade.entryTime,trade.time);
  }
  for (const bad of ['2024-02-30','2024-03-01T00:00:00.001Z']) {
    const csv=header+first.replace('2024-03-01T01:00+02:00',bad);
    assert.throws(()=>timing(csv),/Line 2.*entry/);
    assert.throws(()=>audit(csv),/Line 2.*entry/);
    assert.throws(()=>parse(csv,'zh',undefined,{timing:true}),/第 2 行.*开仓/);
    assert.equal(parse(csv).trades.length,1);
  }
});

test('audit honors symbol-scoped duplicate detection and rejects blank or conflicting fields',()=>{
  const csv=header+first+'\n';
  const report=audit(csv+first+'\n'+first.replace('ethusdt','btc'));
  assert.equal(report.duplicates,1);
  assert.deepEqual(report.trades.map(t=>[t.symbol,t.id]),[['ETHUSDT','0001'],['BTC','0001']]);
  assert.throws(()=>audit(csv+first.replace('01:00+02:00','00:00+02:00')),/Line 3.*Conflicting/);
  assert.throws(()=>audit(header+first.replace('0001','')),/Empty id/);
  assert.throws(()=>audit(header+first.replace(',.1,',',,')),/fee/);
  assert.throws(()=>audit(header+first.replace(',-.2',',')),/funding/);
});

test('timed fills infer the first open per flat-to-flat round regardless of file order',()=>{
  const csv=[
    'time,symbol,side,price,qty,fee,funding,id',
    '2025-01-02,A,Buy,12,1,.1,0,002',
    '2025-01-01,A,Buy,10,1,.1,0,001',
    '2025-01-03,A,Sell,14,1,.2,-.5,003',
    '2025-01-04,A,Sell,15,1,.2,0,004',
    '2025-01-05,A,Sell,13,1,.1,0,005',
    '2025-01-06,A,Buy,12,1,.1,.3,006',
  ].join('\n');
  const timed=timing(csv).trades;
  assert.deepEqual(timed.map(t=>[t.entryTime,t.time,t.side,t.net]),[
    [Date.UTC(2025,0,1),Date.UTC(2025,0,4),'Long',5.9],
    [Date.UTC(2025,0,5),Date.UTC(2025,0,6),'Short',1.1]
  ]);
  assert.deepEqual(timed.map(({entryTime,...trade})=>trade),parse(csv).trades);
  assert.throws(()=>audit(csv),/generic closed-trade/);
});

test('paired Binance funding preserves entry and close times and audit rejects exchange exports',()=>{
  const main=example('binance');
  const paired=parse(main,'en',example('binance-funding'),{timing:true});
  assert.deepEqual(paired.trades.map(t=>[t.entryTime,t.time,t.net]),[
    [Date.UTC(2025,3,3,9,5),Date.UTC(2025,3,3,13,42,11),17]
  ]);
  for (const name of ['binance','okx','bybit']) assert.throws(()=>audit(example(name)),/generic closed-trade/);
});

test('raw CSV reader preserves headers, quoted cells, physical line numbers and bilingual errors',()=>{
  const input='\uFEFFsignal_id,status,notes\r\n001,filled,"a,b\r\n""c"""\r\n\r\n002,missed,';
  assert.deepEqual(columnsOf(input),{
    header:['signal_id','status','notes'],
    rows:[{line:2,fields:['001','filled','a,b\n"c"']},{line:5,fields:['002','missed','']}]
  });
  assert.deepEqual(columnsOf('id,status\n').rows,[]);
  assert.throws(()=>columnsOf(''),/Line 1.*Empty/);
  assert.throws(()=>columnsOf('id,status\nA,"B\nC"\ninvalid'),/Line 4.*Column/);
  assert.throws(()=>columnsOf('id,status\nA,"missing','zh'),/第 2 行.*引号/);
});

test('timestamp accepts Unix seconds and milliseconds, strict offsets and leap days',()=>{
  assert.equal(timestamp('1704067200'),timestamp('1704067200000'));
  assert.equal(timestamp('2024-02-29T19:00-05:00'),timestamp('2024-03-01'));
  assert.equal(timestamp('2024-02-29 23:59:59.999'),Date.UTC(2024,2,1)-1);
  for (const s of ['2025-02-29','2024-04-31','2024-04-01T00:00+24:00','']) assert.ok(Number.isNaN(timestamp(s)));
});
