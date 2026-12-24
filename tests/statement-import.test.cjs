'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../src/import.js');
require('../src/statement-import.js');
const {parse}=globalThis.StatementImport;

const header='成交日期,证券代码,操作,成交数量,成交金额';
const buy='20250102,000001,证券买入,100,1000.30';
const sell='20250103,000001,证券卖出,100,1200.40';
const csv=(...lines)=>lines.join('\n');

test('statements retain physical lines, Shanghai time and leading zeros in chronological order',()=>{
  const text=[
    '\uFEFF成交日期,成交时间,证券代码,买卖标志,成交数量,成交价格,成交金额,费用合计,成交编号,备注',
    '2025-01-03,14:55:01,000001,证券卖出,100,12.00,1200.40,5.01,003,"a,b"',
    '20250102,09:35:20,1,证券买入,50,10.00,500.10,5.00,002,b',
    '20250102,09:35:19,000001,证券买入,50,10.00,500.20,5.00,001,c'
  ].join('\r\n');
  const report=parse(text);
  assert.equal(report.duplicates,0);
  assert.equal(report.missingIds,0);
  assert.equal(report.missingFees,0);
  assert.deepEqual(report.rows.map(r=>[r.line,r.time,r.hasTime,r.code,r.side,r.qty,r.amount,r.fee,r.reason]),[
    [4,Date.UTC(2025,0,2,1,35,19),true,'000001','buy',50,50020n,500n,''],
    [3,Date.UTC(2025,0,2,1,35,20),true,'000001','buy',50,50010n,500n,''],
    [2,Date.UTC(2025,0,3,6,55,1),true,'000001','sell',100,120040n,501n,'']
  ]);
});

test('tab-delimited statements support Excel serial dates, fractional times and exact price × shares',()=>{
  const text=csv(
    '成交日期\t成交时间\t证券代码\t操作\t成交数量\t成交价格\t费用合计',
    '45659\t0.40625\t1\t买入\t300\t10.11\t0'
  );
  const {rows}=parse(text);
  assert.equal(rows.length,1);
  const [r]=rows;
  assert.equal(r.time,Date.UTC(2025,0,2,1,45));
  assert.equal(r.hasTime,true);
  assert.equal(r.amount,303300n);
  assert.equal(r.fee,0n);
});

test('undated or impossible fills fail, and day-only dates do not claim intraday precision',()=>{
  const report=parse(csv(header,buy,sell));
  assert.ok(report.rows.every(r=>!r.hasTime));
  assert.throws(()=>parse('证券代码,操作,成交数量,成交金额\n000001,买入,100,1000'));
  for (const date of ['', '20250229','2025-04-31']) {
    assert.throws(()=>parse(csv(header,buy.replace('20250102',date))));
  }
  assert.throws(()=>parse(csv(header+',成交时间',buy+',25:00:00')));
});

test('net debit and credit reconcile fees in cents on each side without double counting',()=>{
  const text=csv(header+',发生金额,佣金,印花税,过户费,其他费',
    buy+',-1005.35,5.00,0,0.03,0.02',sell+',1194.32,5.00,1.00,0.03,0.05');
  const report=parse(text);
  assert.deepEqual(report.rows.map(r=>r.fee),[505n,608n]);
  assert.equal(report.missingFees,0);
  assert.throws(()=>parse(csv(header+',发生金额',buy+',1005.35')));
  assert.throws(()=>parse(csv(header+',发生金额',sell+',-1194.32')));
});

test('itemized fees sum exactly and unknown costs remain distinct from explicit zeros',()=>{
  const text=csv(header+',佣金,印花税,过户费,其他费',buy+',5,0,0.13,0.02',sell+',5,1.01,0.03,0');
  assert.deepEqual(parse(text).rows.map(r=>r.fee),[515n,604n]);
  for(const [suffix,fees] of [['',''],[',佣金',',5.00'],[',佣金,印花税',',5,0']]) {
    const report=parse(csv(header+suffix,buy+fees));
    assert.equal(report.missingFees,1);
    assert.equal(report.rows[0].fee,null);
  }
  const zero=parse(csv(header+',费用合计',buy+',0.00'));
  assert.equal(zero.missingFees,0);
  assert.equal(zero.rows[0].fee,0n);
});

test('execution IDs are scoped by date and symbol, and conflicting repeats fail',()=>{
  const columns=header+',成交编号';
  const one=buy+',001';
  const otherCode=one.replace('000001','600001');
  const report=parse(csv(columns,one,one,otherCode,sell+',001'));
  assert.equal(report.duplicates,1);
  assert.equal(report.missingIds,0);
  assert.equal(report.rows.length,3);
  assert.throws(()=>parse(csv(columns,one,one.replace('1000.30','1000.31'))));
});

test('multiple fills of one order do not collapse even when their amounts match',()=>{
  const text=csv(header+',委托编号',buy+',A',buy+',A');
  const report=parse(text);
  assert.equal(report.duplicates,0);
  assert.equal(report.rows.length,2);
  assert.equal(report.missingIds,2);
});

test('multiple cash accounts or foreign currency reject the whole statement',()=>{
  const columns=header+',资金账号,币种';
  const a=buy+',11000,人民币';
  const b=sell+',11000,人民币';
  assert.equal(parse(csv(columns,a,b)).rows.length,2);
  assert.throws(()=>parse(csv(columns,a,b.replace('11000','22000'))));
  assert.throws(()=>parse(csv(columns,a,b.replace('人民币','美元'))));
});

test('corporate actions retain the affected symbol and cash transfers cannot create fills',()=>{
  const text=csv(header,buy,'20250103,000001,红利派息,0,10',
    '20250106,000001,送股,10,0','20250107,,银证转账,0,1000');
  const {rows}=parse(text);
  assert.deepEqual(rows.map(r=>[r.side,r.reason]),[
    ['buy',''],['other','corporate'],['other','corporate'],['other','ignored']
  ]);
  assert.equal(rows[1].code,'000001');
  assert.equal(rows[2].code,'000001');
});

test('reject fractional or zero share counts, malformed cash and missing identifiers of the security',()=>{
  for(const row of [
    buy.replace(',100,',',0,'),buy.replace(',100,',',1.5,'),
    buy.replace('1000.30','bad'),buy.replace('000001',''),buy.replace('000001','0000001')
  ]) assert.throws(()=>parse(csv(header,row)));
});

test('spreadsheet decimal expansions, quoted codes and itemized charges settle in fen',()=>{
  const report=parse(csv(header+',佣金,印花税,过户费',buy.replace('000001','="000001"')+',5,0,0.07000000000000001'));
  assert.equal(report.rows[0].code,'000001');
  assert.equal(report.rows[0].fee,507n);
  assert.equal(parse(csv(header+',费用合计',buy+',.05')).rows[0].fee,5n);
  assert.equal(parse(csv(header+',佣金,印花税,过户费,经手费',buy+',5,0,0.02,1')).missingFees,1);
  assert.throws(()=>parse(csv(header+',佣金,发生金额',buy+',5,-1000.30')));
});

test('synthetic export and in-app example reconcile including pending and excluded securities',()=>{
  require('../src/statement-demo.js');
  require('../src/statement-ledger.js');
  const path=require('node:path');
  const text=require('node:fs').readFileSync(path.join(__dirname,'../examples/ashares.csv'),'utf8');
  assert.equal(text.trim().replaceAll('\r',''),globalThis.StatementDemo);
  const data=globalThis.StatementLedger.analyze(parse(text).rows);
  assert.deepEqual(data.stats,{net:1123.02,gross:1191,fee:67.98,wins:2});
  assert.deepEqual(data.cycles[1].lines,[2,3,5,7]);
  assert.equal(data.open[0].remaining,600);
  assert.equal(data.excluded[0].reason,'short');
});

test('the normal upload dialog recognizes equity headers and no account identifiers are retained',()=>{
  require('../src/statement-file.js');
  const {looksLikeStatement}=globalThis.StatementFile;
  const bytes=str=>new TextEncoder().encode(str).buffer;
  const input=csv(header+',资金帐号,股东代码,成交编号',buy+',PRIVATE-A,PRIVATE-B,PRIVATE-ID');
  assert.equal(looksLikeStatement(bytes(input)),true);
  assert.equal(looksLikeStatement(bytes('time,symbol,side,qty,price\n2025-01-01,ABC,Buy,10,1')),false);
  const report=parse(input);
  assert.doesNotMatch(JSON.stringify(report,(_,v)=>typeof v==='bigint'?String(v):v),/PRIVATE/);
});
