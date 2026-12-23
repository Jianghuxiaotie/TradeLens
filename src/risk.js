(() => {
  'use strict';
  const number = n => n.toLocaleString('en-US');
  const pct = v => (v*100).toFixed(2)+'%';
  const amount = v => Math.abs(v)<1e-10?'0':v.toLocaleString('en-US',{notation:'compact',maximumSignificantDigits:3});
  const line = (array,x,y) => 'M'+array.map((v,i)=>x(i).toFixed(1)+','+y(v).toFixed(1)).join('L');
  const label = (x,y,str,anchor='start') => `<text x="${x}" y="${y}" text-anchor="${anchor}">${str}</text>`;
  const options = (values,chosen,format) => values.map(v=>`<option value="${v}" ${v===chosen?'selected':''}>${format(v)}</option>`).join('');
  const defaults = {method:'block',runs:10000,block:5,exposure:1,floor:.9,metric:'drawdown'};
  let settings = {...defaults};
  function reset() { settings = {...defaults}; }

  function paths(result, cash, t, compact) {
    const {samplePaths, pathSteps, horizon} = result;
    const w = compact?352:710, h = compact?211:244;
    const l = 54, r = w-13, b = h-30, a = 15;
    const x = i=>l+(r-l)*pathSteps[i]/horizon;
    const actual = [];
    let sum=0, step=0;
    for (const index of pathSteps) {
      while (step<index) sum+=cash[step++];
      actual.push(sum*result.exposure);
    }
    const data=samplePaths.flat().concat(actual);
    const low = Math.min(...data,0), high = Math.max(...data,0);
    const unit = 10**Math.floor(Math.log10((high-low||1)/4));
    const spacing=([1,1.5,2,2.5,3,4,5,6,8,10].find(v=>v*unit>=(high-low)/4)||10)*unit;
    const min = Math.floor(low/spacing), max = Math.max(min+1,Math.ceil(high/spacing));
    const y = v=>b-(b-a)*(v/spacing-min)/(max-min);
    let svg='';
    for(let i=min;i<=max;i++){
      const py=y(i*spacing);
      svg+=`<path d="M${l} ${py}H${r}" stroke="${i===0?'#9da9c7':'#485371'}" stroke-dasharray="${i===0?'0':'3 5'}"/>`+
        label(l-9,py+4,amount(i*spacing),'end');
    }
    const ticks=Math.min(compact?3:5,horizon);
    for(let i=0;i<=ticks;i++){
      const v=Math.round(horizon*i/ticks);
      svg+=label(l+(r-l)*v/horizon,h-5,number(v),i===0?'start':i===ticks?'end':'middle');
    }
    for (const path of samplePaths) svg+=`<path d="${line(path,x,y)}" stroke="#b9a8ff" stroke-width="1.3" opacity=".35" fill="none"/>`;
    svg+=`<path d="${line(actual,x,y)}" fill="none" stroke="#53e5c2" stroke-linejoin="round" stroke-width="2.6"/>
      <circle cx="${r}" cy="${y(actual.at(-1))}" r="4" fill="#53e5c2" stroke="#10162f" stroke-width="1.5"/>`;
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${t('Sample paths and historical cumulative P&L','抽样路径与历史累计盈亏')}">${svg}</svg>`;
  }

  function distribution(series,metric,t) {
    const vals = series.values;
    const min=vals[0], max=vals.at(-1);
    const fmt = metric==='drawdown'?pct:metric==='streak'?number:amount;
    const count = min===max ? 1 : metric==='streak'?Math.min(22,max-min+1):22;
    const hist = Array(count).fill(0);
    const span = (max-min+(metric==='streak'?1:0) || 1)/count;
    for(const v of vals) hist[Math.min(count-1,Math.floor((v-min)/span))]++;
    const peak = Math.max(...hist);
    const bars = hist.map((n,i)=>{
      const start = min+i*span, end = min+(i+1)*span;
      const interval = count===1 ? fmt(min) : metric==='streak'?
        (span===1?number(start):number(Math.ceil(start))+' – '+number(Math.ceil(end)-1)) : fmt(start)+' – '+fmt(end);
      return `<div data-tip="${interval} · ${number(n)} ${t('paths','条路径')}" style="height:${100*n/peak}%"></div>`;
    }).join('');
    return `<div class="bins">${bars}</div><div class="risk-axis"><span>${fmt(min)}</span>
      <span>${min===max?t('All equal','结果相同'):fmt(max)}</span></div>`;
  }

  function inference(significance,t,signed) {
    const {status,pValue,mean,runs,block}=significance;
    const disabled = {
      small:t('Need at least 30 trades and five complete blocks.','至少需要 30 笔交易和 5 个完整区块。'),
      constant:t('All outcomes are identical. A resampling test is uninformative.','所有交易盈亏相同，重采样无法估计波动。'),
      degenerate:t('Resampled totals have no variation. Try a shorter block.','重采样结果无变化，可以尝试较短的区块。'),
      'few-runs':t('Too few resamples. Shorten the report window.','重采样次数过少，请缩短报告日期范围。')
    };
    const value = pValue===null?'—':pValue<.0001?'<0.0001':pValue.toFixed(4);
    return `<section class="panel risk-test">
      <h2>${t('Is the mean above zero?','平均每笔盈亏是否高于零？')}</h2>
      <div class="test-stats"><div><small>${t('Observed mean','样本每笔均值')}</small><b>${signed(mean)}</b></div>
        <div><small>${t('One-sided p-value','单侧 p 值')}</small><b>${value}</b></div></div>
      <p>${disabled[status] || t(
        'If the true mean were zero, this estimates how often a resampled mean would be at least as high as the observed one. It does not give the probability that profit came from luck.',
        '假设真实均值为零，p 值估计重采样均值达到或超过观测均值的概率。它不能告诉你盈利靠运气的概率。')}</p>
      <div class="test-note">${t('Centered circular bootstrap','中心化循环区块重采样')} · ${t('Block','区块')} ${block} · ${number(runs)} ${t('draws','次')}</div>
    </section>`;
  }

  function mount(root, {t,icon,signed,opening,trades}) {
    const n=trades.length;
    const counts = [1,3,5,10,20,30,50].filter(x=>x<=n);
    const selected=counts.includes(settings.block)?settings.block:1;
    const metricOptions = {drawdown:t('Max drawdown','最大回撤'),streak:t('Loss streak','最长连亏'),ending:t('Ending P&L','期末盈亏')};
    const read=id=>root.querySelector('#'+id);
    const control = (id,title,items) => `<label>${title}<span class="select"><select id="${id}">${items}</select>${icon('down',14)}</span></label>`;
    root.innerHTML = `<section class="panel risk-controls">
      ${control('method',t('Path method','路径生成方式'),options(['block','shuffle'],settings.method,
        m=>m==='block'?t('Block bootstrap','区块重采样'):t('Shuffle order','随机重排')))}
      ${control('runs',t('Requested paths','模拟路径数'),options([1000,5000,10000],settings.runs,number))}
      ${control('block-length',t('Block size','每区块笔数'),options(counts,selected,number))}
      ${control('exposure',t('Position scale','仓位倍数'),options([.25,.5,1,1.5,2,3,5],settings.exposure,v=>v+'×'))}
      ${control('floor',t('Balance floor','余额预警线'),options([.2,.3,.5,.7,.8,.9],settings.floor,v=>Math.round(v*100)+'%'))}
      <button class="btn" id="reset-risk">${icon('refresh',15)}${t('Reset','重置')}</button>
    </section><div id="risk-result" aria-live="polite"></div>`;
    let result;
    function drawDistribution() {
      const series=result[settings.metric];
      const fmt=settings.metric==='drawdown'?pct:settings.metric==='ending'?signed:number;
      read('hist').innerHTML = distribution(series,settings.metric,t) +
        `<div class="risk-percentiles">${['p05','p50','p95'].map(p=>`<div><small>${p.toUpperCase()}</small><b>${fmt(series[p])}</b></div>`).join('')}</div>`;
    }
    function drawPaths() {
      if (!root.isConnected || !result) return;
      const plot=read('path-plot');
      plot.innerHTML=paths(result,trades.map(x=>x.net),t,plot.clientWidth<500);
    }
    function update() {
      settings = {method:read('method').value,runs:+read('runs').value,block:+read('block-length').value,
        exposure:+read('exposure').value,floor:+read('floor').value,metric:settings.metric};
      result=globalThis.TradeSimulation.run(trades,opening,settings);
      const {runs,horizon,block,method,drawdown,streak,floorRate,ruinRate,riskByExposure,requestedRuns,significance}=result;
      const count = number(runs);
      const floorText=Math.round(result.floor*100)+'%';
      const used = runs===requestedRuns?'':t(' · Run count capped to keep the full trade history.',' · 大样本降低模拟次数，保留全部交易。');
      const rate = v=>v===0?t('0 hits','0 次'):pct(v);
      const distributionOptions=options(Object.keys(metricOptions),settings.metric,key=>metricOptions[key]);
      const desc = method==='block' ?
        t(`Resample groups of ${block} consecutive trades with replacement. A group can wrap from the end to the start.`,
          `每次连续抽取 ${block} 笔，允许重复抽样。区块到达样本末尾后可从开头继续。`):
        t('Shuffle every trade once per path. Final P&L stays fixed. Block size only affects the test of the mean.',
          '每条路径随机重排全部交易，期末盈亏保持不变。区块长度仅用于均值检验。');
      const row=(name,value)=>`<div><small>${name}</small><b>${value}</b></div>`;
      read('risk-result').innerHTML=`<div class="risk-caption"><p><b>${count} ${t('paths','条路径')}</b> · ${number(horizon)} ${t('trades per path','笔 / 路径')} · ${desc}${used}</p></div>
        <div class="risk-grid">
          <section class="risk-paths">
            <div class="panel-title"><h2>${t('Monte Carlo · Cumulative P&L','蒙特卡洛模拟 · 累计盈亏')}</h2>
              <span>${number(result.samplePaths.length)} / ${count}</span></div>
            <div class="risk-key"><span>${t('Historical order','历史顺序')}</span>
              <span>${t('Sampled paths','抽样路径')}</span><span>${t('Trade number →','交易笔数 →')}</span></div>
            <div id="path-plot"></div>
          </section>
          <section class="panel risk-hist"><div class="panel-title"><h2>${t('Distribution','结果分布')}</h2>
            <label class="select"><select id="metric-risk" aria-label="${t('Metric','指标')}">${distributionOptions}</select>${icon('down',14)}</label></div>
            <p>${t('Path counts across all simulations','各区间内的路径数量')}</p>
            <div id="hist"></div>
          </section>
        </div>
        <div class="panel risk-readout">
          ${row(t('Max drawdown · P95','最大回撤 · P95'),pct(drawdown.p95))}
          ${row(t('Longest loss streak · P95','最长连亏 · P95'),streak.p95+t(' trades',' 笔'))}
          ${row(t('Reached '+floorText+' of starting balance','余额触及期初 '+floorText),pct(floorRate))}
          ${row(t('Reached zero or below','余额耗尽比例'),pct(ruinRate))}
        </div>
        <div class="risk-grid">
          <section class="panel risk-sizing"><div class="panel-title">
            <h2>${t('How much does size matter?','仓位变化会怎样？')}</h2>
            <small>${t('Starting balance ','期初余额 ')}${signed(opening).replace(/^\+/,'')}</small></div>
            <div class="sizing-row"><span>${t('Scale','仓位')}</span><span>${t('Hit floor','触及预警线')}</span><span>${t('Hit zero','余额耗尽')}</span></div>
            ${riskByExposure.map(({exposure,ruinRate,floorRate})=>`<div class="sizing-row ${exposure===result.exposure?'current':''}">
              <b>${exposure}×</b><span><i style="width:${100*floorRate}%"></i>${rate(floorRate)}</span>
              <span><i style="width:${100*ruinRate}%"></i>${rate(ruinRate)}</span></div>`).join('')}
            <p>${t('Same paths at each scale. Zero hits in this sample cannot rule out future losses.',
              '各仓位使用同一组路径。模拟中未出现的情况，未来仍可能发生。')}</p>
          </section>
          ${inference(significance,t,signed)}
        </div>
        <details class="panel risk-notes"><summary>${t('Assumptions and limits','计算假设与限制')}</summary>
          <p>${t('The multiplier scales the recorded cash P&L of every trade, including its costs. No position resizing, deposits, margin calls or open-position losses are modeled. The chart shows up to 32 paths with up to 100 points each. All trades enter the statistics.',
            '仓位倍数按比例缩放每笔现金盈亏及其成本。不模拟复利调仓、出入金、强平或持仓浮亏。图中最多展示 32 条路径，每条最多 100 个点，统计使用全部交易。')}</p>
          <p>${t('A path hits the floor if a realized balance reaches the selected share of the starting balance or lower. Ruin means any balance at or below zero. Paths continue after that point, so peak-to-trough drawdown can exceed 100%. P95 is the 95th percentile of simulated outcomes.',
            '预警线按期初余额的一定比例设置，余额等于或低于它就算触线。破产定义为平仓余额曾经不大于零，此后仍按假设继续推演，因此最大回撤可超过 100%。P95 是模拟结果的第 95 百分位。')}</p>
          <p>${t('The mean test centers the original P&L at zero, then resamples circular blocks. It uses the original trade size regardless of the scale setting. It assumes a stable distribution and short-range dependence. Try multiple block lengths and report sensitivity. No adjustment for selecting a strategy or testing many variants.',
            '均值检验先将原始盈亏减去样本均值，再做循环区块重采样。检验使用原始仓位，不受模拟倍数影响。它假定分布相对稳定、依赖主要发生在邻近交易间。应检查不同区块长度下的结果变化，检验未校正策略筛选和多重比较。')}</p>
          <p>${t('No p-value below 30 trades, five full blocks or 199 resamples, or if variation is absent. Seed 42 makes repeated runs reproducible.',
            '少于 30 笔交易、5 个完整区块或 199 次重采样，或样本缺乏变化时不报告 p 值。使用固定随机种子 42 方便复核。')}</p>
        </details>`;
      read('metric-risk').onchange = e=>{settings.metric=e.target.value;drawDistribution();};
      drawPaths();
      drawDistribution();
    }
    for(const id of ['method','runs','block-length','exposure','floor']) read(id).onchange=update;
    read('reset-risk').onclick=()=>{
      reset();
      for (const key of ['method','runs','exposure','floor']) read(key).value=settings[key];
      read('block-length').value=counts.includes(settings.block)?settings.block:1;
      update();
    };
    update();
    return drawPaths;
  }
  globalThis.TradeRisk={mount,reset};
})();
