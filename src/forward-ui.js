(() => {
  'use strict';
  const F = globalThis.TradeForward;
  const esc = value => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const utc = value => new Date(value).toISOString().slice(0,19).replace('T',' ');

  function mount(root,{t,icon,signed}) {
    const $ = selector=>root.querySelector(selector);
    const messages = {
      version:t('Enter a version label.','请填写版本别名。'),
      count:t('Use an integer from 1 to 100,000.','样本数须为 1 至 100,000 之间的整数。'),
      threshold:t('Enter a mean threshold.','请填写均值门槛。'),
      start:t('Set a valid UTC start.','请填写有效的 UTC 起点。'),
      past:t('Choose a future start or explicitly select historical practice.','正式验证须选择未来起点。回看旧数据请勾选历史演示。'),
      columns:t('Include id, fee and funding in the closed-trade CSV.','通用平仓 CSV 必须有 id、fee 和 funding 列。'),
      entry:t('This case requires entryTime on every row.','本验证单要求每行提供 entryTime。'),
      duplicates:t('Remove duplicate records before registering.','存在重复记录，请核对并去重。'),
      revision:t('The registered trades changed or were removed. Check the cumulative file.','已登记交易被改写或缺失。请检查累计文件及同一时点的行序。'),
      future:t('A close is dated in the future. Check the UTC export.','存在未来平仓时间，请核对 UTC 导出。'),
      record:t('Invalid or inconsistent TradeLens case record.','验证单格式无效或内容不一致。'),
      csv:t('Check the UTF-8 closed-trade CSV, amounts, timestamps and unique IDs.','请核对 UTF-8 通用平仓 CSV、金额、时间及唯一编号。'),
      size:t('Limit CSV to 10 MiB and case JSON to 64 KiB.','CSV 限 10 MiB，验证单 JSON 限 64 KiB。')
    };
    const money = value=>Number(value.toFixed(2))===value?signed(value):'$'+value;
    const badge = text=>`<p class="forward-status warn">${text}</p>`;
    function form() {
      const tomorrow = new Date(Date.now()+86400000).toISOString().slice(0,10)+'T00:00';
      return `<h2>${t('Lock your decision rule','先定规则，再看结果')}</h2>
        <p class="forward-lead">${t('Use a version label you can recognize later. Set the minimum mean net P&L per trade before inspecting any outcomes.','用别名区分策略版本。在查看盈亏之前，写下每笔平均净盈亏至少要达到多少。')}</p>
        <form id="forward-form">
        <div class="forward-form">
          <label class="field">${t('Version label','版本别名')}<input id="forward-version" required maxlength="48" value="v1" autocomplete="off"></label>
          <label class="field">${t('Start · UTC','验证起点 · UTC')}<input id="forward-start" type="datetime-local" value="${tomorrow}" required></label>
          <label class="field">${t('Next N closes','未来 N 笔平仓')}<input id="forward-count" type="number" value="50" min="1" max="100000" required></label>
          <label class="field">${t('Mean threshold · USD','平均净盈亏门槛 · 美元')}<input id="forward-threshold" type="number" step="any" value="0" required></label>
          <label class="wide forward-check"><input id="forward-entry" type="checkbox">${t('Also require entry on or after the start (entryTime)','仅纳入起点及以后开仓的交易（需 entryTime）')}</label>
          <label class="wide forward-check"><input id="forward-historical" type="checkbox">${t('Historical practice only','仅作历史演示，允许过去的起点')}</label>
        </div><div class="forward-actions">
          <button class="btn primary" id="forward-lock">${icon('lock',15)}${t('Lock rules','锁定规则')}</button>
          <button type="button" class="btn" id="forward-demo">${t('Try synthetic data','试用合成样例')}</button>
        </div></form>`;
    }
    function details(plan) {
      const result=plan.settled;
      return `<h2>${plan.historical?t('Historical practice · rules locked','历史演示 · 规则已锁定'):t('Forward test · rules locked','前瞻验证 · 规则已锁定')}</h2>
      <div class="forward-locked">
        <div class="forward-meta">
          <span>${t('Version','版本')}<b>${esc(plan.version)}</b></span>
          <span>${t('Start · UTC','起点 · UTC')}<b>${utc(plan.start)}</b></span>
          <span>${t('Eligible trades','样本条件')}<b>${plan.requireEntry?t('Enter and close from start','起点及以后开仓并平仓'):t('Close from start','起点及以后平仓')}</b></span>
          <span>${t('Mean threshold','每笔均值门槛')}<b>≥ ${money(plan.threshold)}</b></span>
        </div>
        <div class="forward-progress"><div><small>${t('Registered','已登记')}</small><b>${plan.registered} / ${plan.count}</b></div>
        <div><small>${t('Mean net','平均净盈亏')}</small><b>${result?money(result.mean):'—'}</b></div>
        <div><small>${t('Threshold','门槛')}</small><b>${!result?'—':result.passed?t('Met','达到'):t('Below','未达')}</b></div></div>
        ${result?`<div class="forward-reveal"><h3>${t('First ','前 ')+plan.count+t(' eligible closes',' 笔符合条件的平仓')}</h3>
          <p>${utc(result.first)} – ${utc(plan.windowEnd)} UTC</p>
          <p>${t('The threshold applies only to this sample.','结论只针对本次样本和预设门槛。')}</p></div>`:
          `<label class="forward-file"><input id="forward-file" type="file" accept=".csv,text/csv"><b>${icon('upload',18)}${t('Choose cumulative CSV','选择累计 CSV')}</b>
          <small>${t((plan.count-plan.registered)+' closes remaining. P&L stays hidden.','还差 '+(plan.count-plan.registered)+' 笔平仓，达到目标前隐藏盈亏。')}</small></label>`}
      </div>
      ${plan.firstPreview!==null?badge(t('Possible exposure from a report or signal preview · earliest matching time ','普通报告或漏单核对可能已提前展示结果。最早相关记录 ')+utc(plan.firstPreview)+' UTC'):''}
      ${plan.reused?badge(t('This period overlaps a previous case. Do not count it as independent evidence.','与此前验证单时间重叠，请勿作为独立证据重复计入。')):''}
      <div class="forward-actions"><button class="btn primary" id="forward-save">${icon('download',15)}${t('Save case','保存验证单')}</button>
      <button class="btn" id="forward-new">${t('New case','新建验证单')}</button></div>`;
    }
    function draw() {
      const plan=F.state();
      root.innerHTML=`<div class="forward"><section class="panel">
        ${plan?details(plan):form()}
        <div id="forward-error" role="alert" hidden class="forward-status error"></div>
        </section><section class="panel"><h2>${t('Blind import','如何盲验')}</h2>
        <div class="forward-privacy">
          <p>${t('Lock the rules here before opening the file. Use a cumulative closed-trade CSV with the columns below.','请先在此锁定规则，避免通过普通报告预览。每次导入包含此前记录的通用平仓 CSV，需以下各列。')}</p>
          <code>time, symbol, side, gross, fee, funding, id</code>
          <p>${t('Mean net uses gross − fee + funding. Take the first N closes from the start, keeping file order for ties. The default includes positions opened earlier.','按毛盈亏 − 手续费 + 资金费计算均值。取起点起的前 N 笔平仓，同一时间按文件顺序。默认包含此前已开仓的交易。')}</p>
          <p>${t('Save after each update. Refresh clears this tab. JSON contains rules, progress, a fingerprint, warnings and any settled summary. No trade rows.','每次更新后请保存。刷新会清空当前标签页。JSON 仅含规则、进度、指纹、提醒与揭晓后的摘要，不含交易明细。')}</p>
          <p>${t('Exposure and reuse warnings rely on times in this tab. Local files cannot prove completeness, lock time or prior access.','仅根据本标签页的时间记录提示预览和复用风险。本地文件不能证明数据完整、锁定时间真实或从未查看。')}</p>
        </div><button class="btn" id="forward-open">${icon('upload',15)}${t('Load saved case','加载已保存的验证单')}</button>
        <input id="forward-load" type="file" accept=".json" hidden>
        </section></div>`;
      bind(plan);
    }
    function warn(error,fallback) {
      const target=$('#forward-error');
      target.hidden=false;
      target.textContent=messages[error.message] || messages[fallback];
    }
    function bind(plan) {
      const replace=()=>!plan || window.confirm(t('Replace the current case? Unsaved progress will be lost.','替换当前验证单？尚未保存的进度将丢失。'));
      if (!plan) {
        $('#forward-form').onsubmit=event=>{
          event.preventDefault();
          try {
            F.lock({version:$('#forward-version').value,start:Date.parse($('#forward-start').value+'Z'),
              count:$('#forward-count').valueAsNumber,threshold:$('#forward-threshold').valueAsNumber,
              historical:$('#forward-historical').checked,requireEntry:$('#forward-entry').checked});
            draw();
          } catch(error) { warn(error,'record'); }
        };
        $('#forward-demo').onclick=()=>{
          const data=globalThis.TradeCSV.parse(globalThis.TradeDemo,'en',undefined,{audit:true});
          F.lock({version:'DEMO',start:data.trades[200].time,count:50,threshold:55,historical:true});
          F.evaluate(data);
          draw();
        };
      } else {
        $('#forward-new').onclick=()=>{ if(replace()){ F.newCase(); draw(); } };
        $('#forward-save').onclick=()=>{
          const link=document.createElement('a');
          link.href=URL.createObjectURL(new Blob([JSON.stringify(F.saved(),null,2)],{type:'application/json'}));
          link.download='TradeLens-forward-case.json';
          link.click();
          setTimeout(()=>URL.revokeObjectURL(link.href),1000);
        };
      }
      $('#forward-open').onclick=()=>$('#forward-load').click();
      for(const input of root.querySelectorAll('input[type=file]')) input.onchange=async()=>{
        const file=input.files[0];
        input.value='';
        if(!file)return;
        input.disabled=true;
        const record=input.id==='forward-load';
        try {
          if(file.size>(record?64*1024:10*1024*1024))throw new RangeError('size');
          const bytes=await file.arrayBuffer();
          if(!input.isConnected || F.state()!==plan)return;
          const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
          if(record) {
            const parsed=F.parsePlan(JSON.parse(text));
            if (!replace()) return;
            F.restore(parsed);
          } else F.evaluate(globalThis.TradeCSV.parse(text,'en',undefined,{audit:true}));
          draw();
        } catch(error) {
          if(input.isConnected) warn(error,record?'record':'csv');
        } finally { input.disabled=false; }
      };
    }
    draw();
  }
  F.mount=mount;
})();
