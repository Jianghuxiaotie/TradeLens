(() => {
  'use strict';

  // Retain only validation records and exposure times, never a hidden ledger.
  const cases = new Map();
  const viewed = new Set();
  const basis = 'gross - fee + funding';
  let active = null;

  const validTime = v => Number.isSafeInteger(v) && v >= 0 && v < 253402300800000;
  const validVersion = v => typeof v === 'string' && v.trim() && v.length <= 48;
  const validCount = v => Number.isSafeInteger(v) && v >= 1 && v <= 100000;
  const caseKey = p => JSON.stringify([p.createdAt,p.version,p.start,p.count,p.threshold,p.historical,p.requireEntry]);
  const fail = code => { throw new RangeError(code); };

  // Lightweight consistency marker for cumulative exports, not proof of provenance.
  function fingerprint(rows) {
    let hash = 2166136261;
    for (const r of rows) {
      const text = JSON.stringify([r.id,r.time,r.entryTime,r.symbol,r.side,r.gross,r.fee,r.funding,r.netUnits]);
      for (let i=0; i<text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
      }
    }
    return (hash >>> 0).toString(16).padStart(8,'0') + ':' + rows.length;
  }

  function parsePlan(raw) {
    if (raw?.schema !== 1) fail('record');
    const {version,start,count,threshold,historical,requireEntry,feeBasis,createdAt,
      registered,windowEnd,prefixHash,settled,firstPreview,reused} = raw;
    if (!validVersion(version) || !validCount(count) || !Number.isFinite(threshold) ||
      !validTime(start) || !validTime(createdAt) || createdAt > Date.now() ||
      (!historical && start < createdAt) || feeBasis !== basis ||
      (firstPreview !== null && (!validTime(firstPreview) || firstPreview < start)) ||
      ![historical,requireEntry,reused].every(v=>typeof v === 'boolean') ||
      !Number.isSafeInteger(registered) || registered < 0 || registered > count) fail('record');
    if (registered === 0) {
      if (prefixHash !== null || windowEnd !== null) fail('record');
    } else if (!validTime(windowEnd) || windowEnd < start || windowEnd > Date.now() ||
      typeof prefixHash !== 'string' || !/^[0-9a-f]{8}:\d+$/.test(prefixHash) ||
      prefixHash.split(':')[1] !== String(registered)) fail('record');
    let summary = null;
    if (registered === count) {
      if (!Number.isFinite(settled?.mean) || !validTime(settled.first) ||
        settled.first < start || settled.first > windowEnd ||
        settled.passed !== (settled.mean >= threshold)) fail('record');
      summary = {first:settled.first,mean:settled.mean,passed:settled.passed};
    } else if (settled !== null) fail('record');
    return {schema:1,version,start,count,threshold,historical,requireEntry,feeBasis,createdAt,
      registered,windowEnd,prefixHash,settled:summary,firstPreview,reused};
  }

  function track(plan,time) {
    if (time>=plan.start && (plan.firstPreview===null || time<plan.firstPreview)) plan.firstPreview=time;
  }

  function remember(plan) {
    const key = caseKey(plan);
    const old = cases.get(key);
    if (old && (old.registered > plan.registered ||
      (old.registered === plan.registered && old.prefixHash !== plan.prefixHash))) fail('revision');
    if (old?.firstPreview!=null) track(plan,old.firstPreview);
    plan.reused ||= !!old?.reused;
    // A preview before settlement can expose a later close even before the first upload.
    if (!old?.settled) for (const time of viewed) track(plan,time);
    if (plan.settled && plan.firstPreview>plan.windowEnd) plan.firstPreview=null;
    if (plan.registered) {
      for (const [otherKey, other] of cases) {
        if (key !== otherKey && other.registered && other.start <= plan.windowEnd &&
          plan.start <= other.windowEnd) plan.reused = true;
      }
    }
    cases.set(key,plan);
    active = plan;
    return plan;
  }

  function lock({version,start,count,threshold,historical=false,requireEntry=false}) {
    const createdAt = Date.now();
    if (!validVersion(version)) fail('version');
    if (!validCount(count)) fail('count');
    if (!validTime(start)) fail('start');
    if (!historical && start < createdAt) fail('past');
    if (!Number.isFinite(threshold)) fail('threshold');
    return remember({schema:1,version:version.trim(),start,count,threshold,createdAt,
      historical:!!historical,requireEntry:!!requireEntry,feeBasis:basis,
      registered:0,windowEnd:null,prefixHash:null,settled:null,firstPreview:null,reused:false});
  }

  function evaluate(data) {
    const p = active;
    if (!p || data?.exchange || data?.format !== 'trades' ||
      !data.audit?.hasId || !data.audit.hasFee || !data.audit.hasFunding) fail('columns');
    if (data.duplicates) fail('duplicates');
    if (p.requireEntry && data.trades.some(r=>!Number.isFinite(r.entryTime))) fail('entry');
    const now = Date.now();
    if (data.trades.some(r=>r.time > now)) fail('future');
    // The CSV reader sorts closes stably. Equal close times retain file order.
    const rows = data.trades.filter(r=>r.time >= p.start && (!p.requireEntry || r.entryTime >= p.start))
      .slice(0,p.count);
    if (p.registered && fingerprint(rows.slice(0,p.registered)) !== p.prefixHash) fail('revision');
    const next = {...p,registered:rows.length,windowEnd:rows.at(-1)?.time ?? null,
      prefixHash:rows.length ? fingerprint(rows) : null};
    if (rows.length === p.count) {
      const sum = rows.reduce((total,r)=>total + BigInt(r.netUnits),0n);
      const mean = Number((sum * 10n**18n / BigInt(p.count)) + 'e-36');
      next.settled = {first:rows[0].time,mean,passed:mean >= p.threshold};
    }
    return remember(next);
  }

  // Ordinary previews may lack IDs. Flag possible exposure by time, across accounts.
  const needsWarning = rows => !!active && !active.settled && rows.some(r=>r.time>=active.start);
  function noteViewed(rows) {
    for (const r of rows) {
      viewed.add(r.time);
      if (active && !active.settled) track(active,r.time);
    }
  }
  function reset() { active = null; viewed.clear(); cases.clear(); }
  globalThis.TradeForward = {
    lock,evaluate,needsWarning,noteViewed,reset,parsePlan,
    state:()=>active, newCase:()=>{active=null;},
    saved:()=>parsePlan(active),restore:raw=>remember(parsePlan(raw))
  };
})();
