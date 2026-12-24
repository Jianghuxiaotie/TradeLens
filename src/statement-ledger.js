(() => {
  'use strict';

  const yuan = fen => fen === null ? null : Number(fen + 'e-2');
  const addFees = (a,b) => a === null || b === null ? null : a+b;
  const shanghaiDay = time => Math.floor((time + 8*3600000) / 86400000);

  // A date-only fill can fall anywhere in its local trading day. The order
  // matters only when both directions occur for the same security that day.
  function ambiguous(day,row) {
    const tied = day.last.time === row.time && day.last.side !== row.side;
    day.mixed ||= day.last.side !== row.side;
    day.dateOnly ||= !row.hasTime;
    day.last = row;
    return tied || (day.mixed && day.dateOnly);
  }

  function toReport(position) {
    const {buy,sell,fee,...details} = position;
    const gross = position.remaining ? null : sell-buy;
    const net = gross === null || fee === null ? null : gross-fee;
    return {...details,buy:yuan(buy),sell:yuan(sell),fee:yuan(fee),gross:yuan(gross),net:yuan(net)};
  }

  function summarize(closed) {
    if (!closed.length) return {gross:null,fee:null,net:null,wins:null};
    let gross=0n,fee=0n,wins=0;
    for (const p of closed) {
      gross += p.sell-p.buy;
      fee = addFees(fee,p.fee);
      if (p.fee !== null && p.sell-p.buy > p.fee) wins++;
    }
    return {gross:yuan(gross),fee:yuan(fee),net:fee===null?null:yuan(gross-fee),wins:fee===null?null:wins};
  }

  // Input is a single account in chronological order, with positive amounts
  // and expenses in integer fen. Assume no starting holdings, never open shorts.
  function analyze(rows) {
    const days = new Map(), positions = new Map(), blocked = new Map();
    const closed = [];
    for (const row of rows) {
      const {code,line,side,time,qty,amount,fee} = row;
      if (!code || (side==='other' && row.reason==='ignored')) continue;
      const issue = blocked.get(code);
      if (side==='other') {
        if (issue?.reason!=='corporate') blocked.set(code,{code,reason:'corporate',line});
        continue;
      }
      if (issue && issue.reason!=='short') continue;
      const date = shanghaiDay(time);
      if (days.get(code)?.date!==date) days.set(code,{date,last:row,mixed:false,dateOnly:false});
      if (ambiguous(days.get(code),row)) {
        blocked.set(code,{code,reason:'ambiguous',line});
        continue;
      }
      // A later tied buy can explain an apparent oversell, so we check
      // ambiguity before skipping a previously blocked security.
      if (issue) continue;
      const p = positions.get(code) ?? {
        code,entryTime:time,qty:0,remaining:0,buy:0n,sell:0n,fee:0n,lines:[]
      };
      if (side==='buy') {
        p.buy += amount;
        p.qty += qty;
        p.remaining += qty;
      } else if (qty <= p.remaining) {
        p.sell += amount;
        p.remaining -= qty;
      } else {
        blocked.set(code,{code,reason:'short',line});
        continue;
      }
      p.time = time;
      p.fee = addFees(p.fee,fee);
      p.lines.push(line);
      if (p.remaining) positions.set(code,p);
      else {
        closed.push(p);
        positions.delete(code);
      }
    }
    // A later discrepancy invalidates even the earlier apparent flat points.
    const eligible = p => !blocked.has(p.code);
    const complete = closed.filter(eligible);
    return {
      cycles:complete.map(toReport),
      open:[...positions.values()].filter(eligible).map(toReport),
      excluded:[...blocked.values()],
      stats:summarize(complete)
    };
  }

  globalThis.StatementLedger = {analyze};
})();
