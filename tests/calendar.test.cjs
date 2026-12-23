'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../src/calendar.js');
const { groupDays, yearGrid, summary, shade } = globalThis.TradeCalendar;
const row = (time,net)=>({time:Date.parse(time),net});

test('UTC day boundaries and annual selection preserve close order', () => {
  const a = row('2024-01-01T07:59:59+08:00',15);
  const b = row('2024-01-01T08:00:00+08:00',-4);
  const c = row('2023-12-31T18:10:00-06:00',2);
  const days = groupDays([a,b,c]);
  assert.deepEqual([...days.keys()],['2023-12-31','2024-01-01']);
  const previous = yearGrid(2023,days);
  const year = yearGrid(2024,days);
  assert.equal(previous.length,365);
  assert.equal(previous.at(-1).net,15);
  assert.deepEqual(year[0].rows,[b,c]);
  assert.equal(year[0].net,-2);
  assert.equal(year[0].weekday,0);
  assert.equal(summary(year).count,2);
});

test('leap days, non-leap centuries and 54 calendar weeks align to Mondays', () => {
  const cells = yearGrid(2012,groupDays([row('2012-02-29',1)]));
  assert.equal(cells.length,366);
  assert.equal(cells[0].weekday,6);
  assert.equal(cells.at(-1).week,53);
  assert.equal(cells.at(-1).weekday,0);
  assert.equal(cells[59].key,'2012-02-29');
  assert.equal(cells[59].net,1);
  assert.equal(cells[59].weekday,2);
  assert.equal(yearGrid(1900,new Map()).length,365);
  assert.equal(yearGrid(2000,new Map()).length,366);
});

test('flat days, tiny gains and empty dates receive different labels', () => {
  const cells = yearGrid(2025,groupDays([
    row('2025-01-01',.1),row('2025-01-01',.2),row('2025-01-01',-.3),
    row('2025-01-03',1e-12),row('2025-01-04',-10),
  ]));
  assert.deepEqual(cells.slice(0,4).map(c=>shade(c,10)),['flat','idle','win1','loss4']);
  const {active,wins,losses,flat,count,net} = summary(cells);
  assert.deepEqual([active,wins,losses,flat,count,net],[3,1,1,1,5,-9.999999999999]);
});

test('best and worst days only include dates with trades and use first occurrence for ties', () => {
  const cells = yearGrid(2024,groupDays([
    row('2024-02-05',10),row('2024-02-05',8),
    row('2024-02-17',18),row('2024-02-25',1),row('2024-04-01',-12),
  ]));
  const february = summary(cells.filter(c=>c.month===2));
  assert.equal(february.best.number,5);
  assert.equal(february.worst.number,25);
  assert.equal(february.net,37);
  assert.equal(summary(cells).worst.key,'2024-04-01');
  const march = summary(cells.filter(c=>c.month===3));
  assert.equal(march.net,0);
  assert.equal(march.active,0);
  assert.equal(march.best,undefined);
  assert.equal(march.worst,undefined);
});
