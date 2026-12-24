(() => {
  'use strict';
  const sampleSignals=`id,signal_time,symbol,side,sim_net
S01,2025-01-02T09:00Z,BTCUSDT,Long,120
S02,2025-01-03T09:00Z,BTCUSDT,Long,-50
S03,2025-01-07T13:00Z,ETHUSDT,Short,-80
S04,2025-01-15T10:00Z,BTCUSDT,Long,260
S05,2025-01-21T11:00Z,ETHUSDT,Short,60
S06,2025-01-23T16:00Z,BTCUSDT,Long,-40
S07,2025-02-04T15:00Z,SOLUSDT,Short,-120
S08,2025-02-10T11:00Z,SOLUSDT,Short,-50
S09,2025-02-18T08:00Z,BTCUSDT,Long,75
S10,2025-02-21T14:00Z,SOLUSDT,Short,160
S11,2025-02-22T14:00Z,SOLUSDT,Short,-45
S12,2025-02-24T13:00Z,BTCUSDT,Long,180
S13,2025-02-25T13:00Z,BTCUSDT,Long,90
S14,2025-02-26T13:00Z,BTCUSDT,Long,80`;
  const sampleExecutions=`id,status
S01,filled
S02,filled
S03,filled
S04,missed
S05,filled
S06,filled
S07,filled
S08,missed
S09,filled
S10,missed
S11,filled
S12,filled
S13,partial
X01,filled`;

  function parse(text, isSignal, lang='en') {
    const {columnsOf,timestamp}=globalThis.TradeCSV;
    const {header,rows}=columnsOf(text,lang);
    const required=isSignal ? ['id','signal_time','symbol','side','sim_net'] : ['id','status'];
    function fail(line,en,zh) {
      throw new Error(lang==='zh' ? '第 '+line+' 行 · '+zh : 'Line '+line+' · '+en);
    }
    if (header.length!==required.length || required.some(key=>!header.includes(key))) {
      fail(1,'Expected columns '+required.join(', '),'所需列为 '+required.join(', '));
    }
    if (!rows.length && isSignal) fail(1,'No signals.','信号表没有记录。');
    const seen=new Set();
    return rows.map(({line,fields})=>{
      const get=k=>fields[header.indexOf(k)];
      const id=get('id');
      if (!/^[a-z0-9][a-z0-9._:/-]{0,95}$/i.test(id) || seen.has(id)) {
        fail(line,'Invalid or duplicate ID. Use a unique code.','编号无效或重复，请使用唯一的字母数字编号。');
      }
      seen.add(id);
      if (!isSignal) {
        const status=get('status').toLowerCase();
        if (!['filled','missed','partial'].includes(status)) {
          fail(line,'Use filled, missed or partial.','状态请填 filled、missed 或 partial。');
        }
        return {id,line,status};
      }
      const time=timestamp(get('signal_time'));
      const symbol=get('symbol').toUpperCase(), side=get('side').toLowerCase();
      if (!Number.isFinite(time)) fail(line,'Invalid signal time.','信号时间无效。');
      if (!/^[A-Z0-9][A-Z0-9._:/-]{0,47}$/.test(symbol)) fail(line,'Invalid symbol.','品种无效。');
      if (!['long','short'].includes(side)) fail(line,'Use Long or Short.','方向请填 Long 或 Short。');
      const amount=get('sim_net');
      if (!/^[+-]?(?:\d{1,15}(?:\.\d{1,12})?|\.\d{1,12})$/.test(amount)) {
        fail(line,'Invalid sim_net. Use plain decimals.','模拟净额无效，请填写普通十进制数字。');
      }
      const [whole,decimal='']=amount.replace(/^[+-]/,'').split('.');
      const units=BigInt(whole+decimal.padEnd(12,'0'))*(amount.startsWith('-')?-1n:1n);
      return {id,line,time,symbol,side,units,net:Number(amount)};
    });
  }

  // Each row within a group has the same chance of being retained under
  // uniform omission. No simulated repetitions or fitted model are needed.
  function analyze(signalText,executionText,lang='en') {
    const signals=parse(signalText,true,lang).sort((a,b)=>a.time-b.time);
    const pending=new Map(parse(executionText,false,lang).map(e=>[e.id,e]));
    const counts={filled:0,missed:0,partial:0,unpaired:0};
    const groups=new Map();
    let total=0n, kept=0n;
    for (const signal of signals) {
      const record=pending.get(signal.id);
      pending.delete(signal.id);
      signal.executionLine=record?.line;
      signal.status=record?.status ?? 'unpaired';
      counts[signal.status]++;
      if (!['filled','missed'].includes(signal.status)) continue;
      const month=new Date(signal.time).toISOString().slice(0,7);
      const key=[month,signal.symbol,signal.side].join('|');
      const group=groups.get(key) ?? {total:0n,count:0,filled:0};
      group.count++;
      group.total+=signal.units;
      total+=signal.units;
      if (signal.status==='filled') {
        kept+=signal.units;
        group.filled++;
      }
      groups.set(key,group);
    }
    const cash=n=>Number(n)/1e12;
    const n=counts.filled+counts.missed;
    let mixed=0, comparableMisses=0, stratified=0;
    for (const group of groups.values()) {
      stratified+=cash(group.total*BigInt(group.filled))/group.count;
      if (group.filled && group.filled<group.count) {
        mixed++;
        comparableMisses+=group.count-group.filled;
      }
    }
    const orphans=[...pending.values()].map(e=>({id:e.id,executionLine:e.line,status:'extra',reported:e.status}));
    return {signals,orphans,counts,n,mixed,comparableMisses,groups:groups.size,
      total:n?cash(total):null,kept:n?cash(kept):null,missed:n?cash(total-kept):null,
      random:n?cash(total*BigInt(counts.filled))/n:null,stratified:n?stratified:null};
  }

  let report, generation=0;
  function reset() { report=null; generation++; }

  function mount(root,{zh,t,icon,signed,full,allowPreview}) {
    const find=s=>root.querySelector(s);
    const fmt=v=>v===null?'—':v!==0&&Math.abs(v)<.01 ?
      (v<0?'−':'+')+'$'+Math.abs(v).toLocaleString('en-US',{maximumSignificantDigits:4}):signed(v);
    const label={
      all:t('All rows','全部记录'),filled:t('Filled','已成交'),missed:t('Confirmed miss','确认漏单'),
      partial:t('Partial','部分成交'),unpaired:t('No execution row','缺执行记录'),extra:t('No signal row','缺信号记录')
    };
    const names={signals:t('Signals','信号表'),executions:t('Execution status','执行表')};
    const file=key=>`<label class="btn miss-file">${icon('upload',16)}<span>${names[key]} CSV</span>
      <input type="file" id="miss-${key}" accept=".csv,text/csv" aria-label="${names[key]} CSV"></label>`;
    root.innerHTML=`<section class="panel miss-import">
      <div class="miss-tools">${file('signals')}${file('executions')}
        <button id="miss-analyze" class="btn primary" disabled>${t('Match by ID','按编号匹配')}</button>
        <button id="miss-reset" class="link">${icon('refresh',15)}${t('Restore example','恢复样例')}</button>
      </div>
      <div class="miss-tools"><small>${icon('lock',14)}${t('Local files only · Same strategy, dates and currency','仅在本地处理 · 请使用同策略、同区间、同币种的记录')}</small>
      <a href="examples/signals.csv" download>${t('Signals sample','信号样例')} ${icon('download',14)}</a>
      <a href="examples/executions.csv" download>${t('Execution sample','执行样例')} ${icon('download',14)}</a></div>
      <details><summary>${t('CSV format & assumptions','CSV 格式与计算假设')}</summary>
        <p>${t('Use two UTF-8 CSVs up to 10 MiB each. Signal columns','请使用两个 UTF-8 CSV 文件，单个不超过 10 MiB。信号表列名')} <code>id,signal_time,symbol,side,sim_net</code>.
        ${t('Use the UTC signal time, Long or Short and the simulated net P&L after costs for each completed hypothetical trade.','填写 UTC 信号时间、Long 或 Short、每笔假设交易结束后的模拟净盈亏（含成本）。')}</p>
        <p>${t('Execution columns','执行表列名')} <code>id,status</code>.
        ${t('One unique, case-sensitive ID per signal in each file. Use filled for complete execution, missed only for a confirmed miss, partial for partial execution. Omit unresolved IDs.','每份表的信号编号须唯一，区分大小写。完全成交填 filled，确认漏单填 missed，部分成交填 partial。状态未知时请在执行表省略该行。')}</p>
      </details><p id="miss-error" role="alert" hidden></p></section><div id="miss-result"></div>`;

    function draw() {
      const d=report || analyze(sampleSignals,sampleExecutions);
      const {signals,orphans,n,counts,kept,random,stratified}=d;
      const compare=!!(counts.filled && counts.missed && d.mixed);
      const gap=compare ? kept-stratified : null;
      const summary=compare && Math.abs(gap)>.000000000001
        ? gap<0?t('More profitable signals were missed','漏掉的信号模拟盈利更高'):t('Missed signals performed worse','漏掉的信号模拟表现更差')
        : compare?t('Same result as the group mean','与组内均值相同'):t('Too little overlap to compare','缺少可对照的同组信号');
      const values=[kept,random,stratified];
      const peak=Math.max(...values.map(v=>Math.abs(v)),.000000000001);
      const bar=(name,value)=>`<div class="miss-bar"><span>${name}</span>
        <div><i style="width:${100*Math.abs(value)/peak}%" class="${value<0?'down':''}"></i></div><b>${fmt(value)}</b></div>`;
      const metric=(title,value)=>`<div><small>${title}</small><b>${value}</b></div>`;
      find('#miss-result').innerHTML=`<div class="miss-cols">
      <section class="miss-hero"><div class="miss-cap">${icon('target',17)}
        ${report?t('Local audit','本地核对'):t('Synthetic example','合成样例')} · ${t('Kept P&L vs group mean','保留净额与分组均值之差')}</div>
        <strong>${fmt(gap)}</strong><h2>${summary}</h2>
        <p>${t('Calculated from simulated net outcomes. Actual fills, slippage and changes to later trades are outside this comparison.','按信号的模拟净盈亏计算。未估计实际成交盈亏、滑点或对后续交易的影响。')}</p></section>
      <section class="panel miss-comparison">
        <h2>${t('Which signals went missing?','漏掉的是哪些信号？')}</h2>
        <p>${t('Simulated net P&L retained after each omission','每种漏单情景下保留的模拟净盈亏')}</p>
        ${bar(t('Confirmed omissions','按确认漏单移除'),kept)}
        ${bar(t('Random · same count','全样本随机漏同等笔数'),random)}
        ${bar(t('Random · same count per group','各组内随机漏同等笔数'),stratified)}
        <p>${t('Exact means under uniform omission. Groups use UTC signal month, symbol and side.','随机对照使用等概率移除的精确均值。按 UTC 信号月份、品种和方向分组。')}</p>
      </section></div>
      <section class="panel miss-summary">
        <div class="miss-grid">
          ${metric(t('Eligible signals','可比信号'),n+' / '+signals.length)}
          ${metric(t('Confirmed misses','确认漏单'),counts.missed)}
          ${metric(t('All eligible · simulated','可比信号模拟总净额'),fmt(d.total))}
          ${metric(t('Misses · simulated','漏单模拟净额'),fmt(d.missed))}
        </div><p>${t('Only filled and confirmed missed signals count. Partial fills and unmatched rows are excluded.','仅比较完全成交与确认漏单，排除部分成交及未配对记录。')}
        ${t(d.comparableMisses+' of '+counts.missed+' misses have a filled signal in the same group. Other groups cannot show selection.',
          counts.missed+' 笔确认漏单中，有 '+d.comparableMisses+' 笔在同组内存在已成交对照。其他组无法识别选择差异。')}
        ${t('This difference alone cannot establish a systematic bias.','仅凭差额无法确定是否存在系统性偏差。')}</p></section>
      <section class="panel table-panel miss-ledger">
        <div class="panel-title"><h2>${t('Match details','逐条核对')}</h2>
          <label class="select"><select id="miss-filter" aria-label="${t('Status','状态')}">
          ${Object.entries(label).map(([k,v])=>`<option value="${k}">${v} (${({all:signals.length+orphans.length,extra:orphans.length,...counts})[k]})</option>`).join('')}</select>${icon('down',14)}</label></div>
        <div class="scroll"><table><thead><tr>
          ${['ID',t('Signal time (UTC)','信号时间 (UTC)'),t('Symbol','品种'),t('Side','方向'),t('Simulated net','模拟净额'),t('Status','状态'),t('Lines · signal / execution','行号 · 信号 / 执行')].map(s=>`<th>${s}</th>`).join('')}
        </tr></thead><tbody></tbody></table></div><div class="pagination"></div></section>`;
      let offset=0;
      const all=signals.concat(orphans);
      function ledger() {
        const key=find('#miss-filter').value;
        const rows=key==='all'?all:all.filter(r=>r.status===key);
        const end=Math.min(offset+8,rows.length);
        find('tbody').innerHTML=rows.slice(offset,end).map(x=>`<tr>
          <td><b>${x.id}</b></td><td>${x.line?full(x.time):'—'}</td><td>${x.symbol??'—'}</td>
          <td>${x.side?x.side==='long'?t('Long','多'):t('Short','空'):'—'}</td>
          <td class="${x.net>0?'pos':x.net<0?'neg':''}">${fmt(x.net??null)}</td>
          <td><span class="miss-status ${x.status}">${label[x.status]}${x.reported?' · '+x.reported:''}</span></td>
          <td>${x.line??'—'} / ${x.executionLine??'—'}</td></tr>`).join('');
        find('.pagination').innerHTML=`<span>${rows.length?offset+1:0} – ${end} / ${rows.length}</span>
          <button class="btn" id="miss-prev" ${offset?'':'disabled'}>${t('Previous','上一页')}</button>
          <button class="btn" id="miss-next" ${end<rows.length?'':'disabled'}>${t('Next','下一页')}</button>`;
        find('#miss-prev').onclick=()=>{offset-=8;ledger();};
        find('#miss-next').onclick=()=>{offset+=8;ledger();};
      }
      find('#miss-filter').onchange=()=>{offset=0;ledger();};
      ledger();
    }
    const input=k=>find('#miss-'+k);
    const files=()=>Object.keys(names).map(k=>input(k).files[0]);
    const error=find('#miss-error');
    const submit=find('#miss-analyze');
    function warn(message) { error.hidden=!message;error.textContent=message; }
    for (const key of Object.keys(names)) input(key).onchange=()=>{
      generation++;
      warn('');
      input(key).previousElementSibling.textContent=names[key]+(input(key).files.length?' ✓':' CSV');
      submit.disabled=!files().every(Boolean);
    };
    submit.onclick=async()=>{
      const pair=files();
      if (!pair.every(Boolean)) return;
      if (pair.some(file=>file.size>10*1024*1024)) return warn(t('Each CSV must be at most 10 MiB.','单个文件不可超过 10 MiB。'));
      const current=++generation;
      submit.disabled=true;
      try {
        const text=await Promise.all(pair.map(file=>file.text()));
        if (current!==generation || !root.isConnected) return;
        const analysis=analyze(...text,zh?'zh':'en');
        if (!allowPreview(analysis.signals)) return;
        report=analysis;
        warn('');
        draw();
      } catch (e) {
        if (current===generation) warn(t('No changes. ','未更新结果。')+e.message);
      } finally {
        if (current===generation) submit.disabled=false;
      }
    };
    find('#miss-reset').onclick=()=>{reset();mount(root,{zh,t,icon,signed,full,allowPreview});};
    draw();
  }
  globalThis.TradeMissed={mount,reset,analyze,sampleSignals,sampleExecutions};
})();
