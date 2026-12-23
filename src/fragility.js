(() => {
  'use strict';

  function analyze(trades, opening, breakpoint = globalThis.TradeBreakpoint.analyze(trades)) {
    const {reportDefaults, run} = globalThis.TradeSimulation;
    const block = trades.length < reportDefaults.block ? 1 : reportDefaults.block;
    const simulation = run(trades,opening,{...reportDefaults,block});
    // Both exposures use identical paths, including any cap on the path count.
    const doubled = simulation.riskByExposure.find(row=>row.exposure===2);
    return {breakpoint,simulation,doubled};
  }

  const chart = content => `<svg class="frag-chart" viewBox="0 0 104 42" aria-hidden="true">${content}</svg>`;
  const marker = (x,y) => `<circle cx="${x}" cy="${y}" r="3" fill="currentColor" stroke="#202843" stroke-width="1.5"/>`;
  const guide = (x,y,endX,endY) => `<path d="M${x} ${y}L${endX} ${endY}" stroke="#a5afcb" stroke-dasharray="2 3"/>`;

  function profitCurve({threshold,winners,total,at}) {
    if (!threshold) return '';
    const end = Math.min(winners,Math.ceil(threshold*1.5));
    const low = at(end).remaining;
    const x = i=>4+96*i/end, y = n=>4+34*(total-n)/(total-low);
    const steps = Math.min(end,48);
    const points = new Set([threshold]);
    for (let i=0;i<=steps;i++) points.add(Math.round(end*i/steps));
    const line = [...points].sort((a,b)=>a-b).map(i=>x(i)+','+y(at(i).remaining)).join(' ');
    return chart(guide(0,y(0),104,y(0))+
      `<polyline points="${line}" stroke="currentColor" stroke-width="2" fill="none"/>`+
      marker(x(threshold),y(at(threshold).remaining)));
  }

  function bars(values, highlight) {
    const peak = Math.max(...values);
    const width = 100/values.length;
    return chart(values.map((v,i)=>{
      const height = peak ? v/peak*36 : 0;
      return `<rect x="${2+(i+.12)*width}" y="${39-height}" rx="1.3" width="${width*.76}" height="${height}"
        fill="currentColor" opacity="${i===highlight?1:.42}"/>`;
    }).join('')+guide(0,40,104,40));
  }

  function drawdowns(series) {
    const {bins,p95Bin} = globalThis.TradeSimulation.histogram(series);
    return bins.length>1 ? bars(bins,p95Bin) : '';
  }

  function render({breakpoint,simulation,doubled}, {t,icon,pct,cash,observed,beforeFunding}) {
    const {total,winners,threshold,at} = breakpoint;
    const {drawdown,block,runs,horizon,riskByExposure,floorRate,floor} = simulation;
    const n = value=>value.toLocaleString('en-US');
    const floorLabel = Math.round(floor*100)+'%';
    const row = (label,value)=>`<span class="frag-row"><span>${label}</span><b>${value}</b></span>`;
    const card = (name,page,exposure,question,value,unit,graphic,rows)=>
      `<button class="frag-item frag-${name}" data-page="${page}" data-scenario="${exposure}">
        <span class="frag-title">${icon(name,18)}${question}${icon('arrow',17)}</span>
        <span class="frag-answer"><span><strong>${value}</strong> ${unit}</span>${graphic}</span>
        ${rows}
      </button>`;

    const profit = threshold ? card('lab','lab',1,
      t('How many missed wins erase profit?','错过几笔，利润就没了？'),
      n(threshold),t('of '+n(winners)+(winners===1?' win':' wins'),'/ '+n(winners)+' 笔盈利'),profitCurve(breakpoint),
      [threshold-1,threshold].map(k=>row(k?t('Miss the top '+n(k),'错过最赚的 '+n(k)+' 笔'):t('Keep all trades','保留全部交易'),cash(at(k).remaining))).join('')) :
      card('lab','lab',1,t('Is there a profit to lose?','当前区间有利润吗？'),
        total<0?t('Loss','本期亏损'):t('Break-even','盈亏持平'),'', '',
        row(t('Recorded P&L','本期盈亏'),cash(total))+row(t('Winning trades','盈利笔数'),n(winners)));

    const depth = card('loss','stress',1,
      t('How deep is the drawdown?','最大回撤有多深？'),
      pct(drawdown.p95),t('Simulated P95','模拟 P95'),drawdowns(drawdown),
      row(t('Historical maximum','历史最大回撤'),pct(observed))+
      row(t('Simulated median','模拟最大回撤中位数'),pct(drawdown.p50)));

    const delta = 100*(doubled.floorRate-floorRate);
    const sizing = card('bars','stress',2,
      t('What if position size doubles?','仓位翻倍，触线比例怎么变？'),
      (delta>0?'+':'')+delta.toFixed(2),t('percentage points','个百分点'),
      bars(riskByExposure.map(r=>r.floorRate),riskByExposure.indexOf(doubled)),
      row(t('1× size · hit floor','1× 仓位触线比例'),pct(floorRate))+
      row(t('2× size · hit floor','2× 仓位触线比例'),pct(doubled.floorRate)));

    const notes = [
      t(n(horizon)+(horizon===1?' close':' closes'),n(horizon)+' 笔平仓'),
      t(n(runs)+' simulated paths',n(runs)+' 条模拟路径'),
      t('Block size '+block,'每区块 '+block+' 笔'),
      t('Floor at '+floorLabel+' of starting balance','预警线为期初余额的 '+floorLabel),
      t('Excludes unrealized losses and liquidation','未模拟浮亏和强平')
    ];
    if (beforeFunding) notes.push(t('Funding excluded','未计资金费'));
    if (horizon<30) notes.push(t('Small sample. Interpret with care.','样本较少，谨慎解读'));
    return `<section class="fragility" aria-label="${t('Strategy fragility','策略脆弱性分析')}">
      <div class="frag-items">${profit}${depth}${sizing}</div>
      <p>${notes.map(label=>`<span>${label}</span>`).join('')}</p>
    </section>`;
  }

  globalThis.TradeFragility = {analyze,render};
})();
