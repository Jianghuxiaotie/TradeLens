const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../src/reports.js');
require('../src/demo.js');
require('../src/import.js');
const demo = TradeCSV.parse(TradeDemo);

test('demo companions are separate ledgers and first import removes all demo reports', () => {
  const reports = TradeReports.create(demo);
  const before = JSON.stringify(demo);
  assert.equal(reports.list().length,3);
  reports.activate(1);
  assert.equal(reports.active.initial,25000);
  assert.notEqual(reports.active.data.trades,demo.trades);
  const custom = {trades:[{net:1}],fundingMissing:true};
  reports.add(custom,800,' alpha ',' swing ');
  assert.equal(reports.list().length,1);
  assert.equal(reports.list()[0].beforeFunding,true);
  assert.equal(reports.active.account,'alpha');
  assert.equal(reports.active.strategy,'swing');
  assert.equal(reports.active.initial,800);
  assert.equal(JSON.stringify(demo),before);
});

test('reports keep their own opening balances and metadata across selection and removal',()=>{
  const reports=TradeReports.create(demo);
  reports.add({trades:[{net:-1}]},1000,'A','short');
  const first=reports.active.id;
  reports.add({trades:[{net:2}],netOnly:true},2000,'A','long');
  const second=reports.active.id;
  assert.notEqual(first,second);
  reports.activate(first);
  assert.equal(reports.active.initial,1000);
  reports.remove(first);
  assert.equal(reports.active.id,second);
  assert.equal(reports.list()[0].netOnly,true);
  reports.remove(second);
  assert.equal(reports.list().length,1);
  reports.restore();
  assert.ok(reports.list().every(row=>row.demo));
  assert.equal(reports.active.data.trades,demo.trades);
});
