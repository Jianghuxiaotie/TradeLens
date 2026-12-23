(() => {
  'use strict';

  let factor = 1, chosen = null, expanded = false;
  const cache = new WeakMap();
  function reset() {
    factor = 1;
    chosen = null;
    expanded = false;
  }
  function baseline(trades) {
    if (!cache.has(trades)) cache.set(trades, globalThis.TradeBreakpoint.analyze(trades));
    return cache.get(trades);
  }

  function invite(trades,t) {
    const {threshold, total, winners} = baseline(trades);
    const question = total > 0
      ? t(`Miss the top ${threshold} of ${winners} winners and the profit is gone.`,
          `盈利交易共 ${winners} 笔，错过其中最赚的 ${threshold} 笔，利润就没了。`)
      : t('P&L is already at or below zero. See how the sample is distributed.',
        '当前样本没有正利润，查看盈利交易的分布。');
    return `<button class="lab-invite" data-page="lab">
      <span>${globalThis.icon('lab',20)}${t('Profit breakpoint','盈利临界点')}</span>
      <b>${question}</b><span>${t('Try it','动手试试')}${globalThis.icon('right',17)}</span>
    </button>`;
  }

  function sampleIndices(end, n) {
    const count = Math.min(end,n);
    return Array.from({length:count+1},(_,i)=>Math.round(end*i/(count||1)));
  }

  // The PNG renderer gets dimensionless values only. Never pass raw trades.
  function cardModel(model, k, {zh, demo, beforeFunding, trades}) {
    const {threshold, winners, total, at} = model;
    const indices = new Set([k, threshold, ...sampleIndices(winners,180),
      ...sampleIndices(Math.min(winners,threshold*2),90)]);
    const points = [...indices].sort((a,b)=>a-b).map(i => {
      const {remaining,randomMean} = at(i);
      return {x:i/winners, y:remaining/total, mean:randomMean/total};
    });
    const selected = at(k);
    return {zh, demo, beforeFunding:!!beforeFunding, feeMultiple:factor, threshold, winners,
      totalTrades:trades.length, k, remaining:selected.remaining/total,
      randomMean:selected.randomMean/total, points};
  }

  function showCard(model, k, context) {
    const {t,modal,icon} = context;
    modal.classList.add('card-modal');
    modal.innerHTML = `<div class="panel-title"><h2 id="modalTitle">${t('Preview share card','预览分享图卡')}</h2>
      <button id="close" aria-label="${t('Close','关闭')}">${icon('close',21)}</button></div>
      <canvas width="1200" height="675"></canvas>
      <p>${t('The image contains counts, ratios and the experiment curve. It leaves out money, dates, symbols and file names. Check the preview before sharing.',
        '图中包含笔数、比例和实验曲线，已去掉金额、日期、交易对和文件名。分享前请确认预览。')}</p>
      <button class="btn primary" id="save-card">${icon('download',17)}${t('Save PNG','保存 PNG')}</button>`;
    const canvas = modal.querySelector('canvas');
    globalThis.TradeCard.draw(canvas, cardModel(model,k,context));
    modal.querySelector('#close').onclick = () => modal.close();
    modal.querySelector('#save-card').onclick = () => {
      const link = document.createElement('a');
      link.download = 'TradeLens-breakpoint.png';
      link.href = canvas.toDataURL('image/png');
      link.click();
    };
    modal.onclose = () => {
      modal.classList.remove('card-modal');
      modal.replaceChildren();
    };
    modal.showModal();
  }

  const tick = (x,y,label,align='middle',color='#adb6d1') =>
    `<text x="${x}" y="${y}" text-anchor="${align}" fill="${color}">${label}</text>`;
  const path = (points,x,y,key) => 'M'+points.map(p=>x(p.i)+','+y(p[key])).join('L');
  const round = n => Math.round(n*100)/100;
  const green = '#58dfba', amber = '#ffc17e';

  function focusEnd(threshold) {
    const pad = threshold>10 ? 5 : 1;
    return Math.max(5,Math.ceil(threshold*1.5/pad)*pad);
  }
  function plot(el, model, k, t, pick) {
    const {winners, threshold, total, at} = model;
    const w = el.clientWidth, h = el.clientHeight;
    if (w<160 || h<90) return;
    const narrow = w<500;
    const right = w-13, bottom = h-29, top = 19;
    const end = expanded || threshold===0 ? winners : Math.min(winners,focusEnd(threshold));
    const indices = new Set([k,threshold,...sampleIndices(end,Math.ceil(w))]);
    const pts = [...indices].sort((a,b)=>a-b).map(i=>({i,...at(i)}));
    const min = Math.min(at(end).remaining,0), max = Math.max(total,0);
    const span = max-min || 1;
    const scale = 10 ** Math.floor(Math.log10(span/4));
    const step = ([1,1.5,2,2.5,3,4,5,6,8,10].find(s=>s*scale>=span/4) || 10)*scale;
    const lo = Math.floor(min/step), hi = Math.max(lo+1,Math.ceil(max/step));
    const format = val => {
      if (val===0) return '0';
      const abs = Math.abs(val);
      if (abs<.001 || abs>=1e9) return val.toExponential(1);
      return val.toLocaleString('en-US',{maximumSignificantDigits:4,notation:abs>=1000?'compact':'standard'});
    };
    const yLabels = Array.from({length:hi-lo+1},(_,i)=>format((lo+i)*step));
    const left = Math.max(...yLabels.map(s=>s.length))*7+14;
    const x = i=>round(left+(right-left)*i/(end||1));
    const y = v=>round(top+(bottom-top)*(hi-v/step)/(hi-lo));
    const zero = y(0);
    let svg = `<defs><linearGradient id="cliffFill" x1="0" y1="0" x2="0" y2="1">
      <stop stop-color="#9b85ff" stop-opacity=".25"/><stop offset="1" stop-color="#9b85ff" stop-opacity=".045"/></linearGradient></defs>`;
    for (let i=lo;i<=hi;i++) {
      const pos = y(i*step);
      svg += `<path d="M${left} ${pos}H${right}" stroke="${i===0?'#8793bd':'#343d5b'}" stroke-dasharray="${i===0?'0':'3 5'}"/>` +
        tick(left-10,pos+4,yLabels[i-lo],'end');
    }
    const labels = sampleIndices(end,narrow?3:5);
    labels.forEach((i,index)=>{
      svg += tick(x(i),h-6,i, index===0?'start':i===end?'end':'middle');
    });
    const biggest = path(pts,x,y,'remaining');
    const random = path(pts,x,y,'randomMean');
    svg += `<path d="${biggest}L${x(end)} ${zero}H${left}Z" fill="url(#cliffFill)"/>
      <path d="${random}" stroke="${green}" fill="none" stroke-width="2.5" stroke-dasharray="6 5"/>
      <path d="${biggest}" stroke="${amber}" fill="none" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"/>`;
    const active = at(k);
    const px = x(k);
    if (threshold && k!==threshold) {
      svg += `<circle cx="${x(threshold)}" cy="${y(at(threshold).remaining)}" r="4.3" stroke="${amber}" stroke-width="2" fill="#171f3d"/>`;
    }
    svg += `<path stroke="#b3bbd6" stroke-width="1.2" stroke-dasharray="3 4" d="M${px} ${top}V${bottom}"/>`;
    for (const [value,color] of [[active.randomMean,green],[active.remaining,amber]]) {
      svg += `<circle cx="${px}" cy="${y(value)}" fill="${color}" r="12" opacity=".17"/>
        <circle cx="${px}" cy="${y(value)}" fill="${color}" r="5.5" stroke="#151c38" stroke-width="2"/>`;
    }
    const bx = Math.max(left+17,Math.min(right-17,px));
    const size = Math.max(32,String(k).length*8+12);
    svg += `<rect x="${bx-size/2}" y="0" width="${size}" height="20" rx="6" fill="#d9d2ff"/>` + tick(bx,14,k,'middle','#171b34');
    el.innerHTML = `<svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${svg}</svg>`;
    el.setAttribute('aria-label',t('P&L by number of missed winners','错过不同笔数后的盈亏'));
    const select = e => {
      if (!end) return;
      const value = (e.clientX-el.getBoundingClientRect().left-left)/(right-left);
      pick(Math.max(0,Math.min(end,Math.round(value*end))));
    };
    el.onpointerdown = e => { el.setPointerCapture(e.pointerId); select(e); };
    el.onpointermove = e => { if (el.hasPointerCapture(e.pointerId)) select(e); };
  }
  const cash = (value, signed) => {
    if (value===0 || Math.abs(value)>=.01) return signed(value);
    const magnitude = Math.abs(value);
    return (value<0?'−':'+')+'$'+(magnitude<1e-6 ? magnitude.toExponential(2) :
      magnitude.toLocaleString('en-US',{maximumSignificantDigits:3}));
  };

  // The public comparison is a concentration test on an existing ledger.
  // We do not infer what trades could have filled the freed capacity.
  function mount(root,context) {
    const {trades,t,signed,full,sideName,icon,netOnly} = context;
    const base = baseline(trades);
    const hasFees = !netOnly && base.feeTotal>0;
    if (!hasFees) factor=1;
    let model = factor===1 ? base : globalThis.TradeBreakpoint.analyze(trades,factor);
    let start = 0;
    const size = 5;
    const fmt = v=>cash(v,signed);
    const amount = v=>`<b class="${v<0?'neg':v>0?'pos':''}">${fmt(v)}</b>`;
    const part = id=>root.querySelector('#'+id);
    const label = t('Missed winners','错过的盈利笔数');

    root.innerHTML = `<div class="lab-grid">
      <section class="lab-hero">
        <div class="lab-cap"><span>${icon('lab',19)} ${t('Profit concentration','盈利集中度')}</span>
          <button id="share-card">${icon('card',16)} ${t('Share card','分享图卡')}</button></div>
        <div id="lab-result"></div>
        <div class="lab-key"><span>${t('Largest winners first','先错过最大盈利')}</span>
          <span>${t('Random winners · mean','随机错过盈利 · 均值')}</span></div>
        <div id="cliff-chart"></div>
        <div class="chart-caption"><span>${label} · ${t('Drag to compare','拖动图表查看')}</span><button id="scale"></button></div>
      </section>
      <section class="panel lab-controls">
        <div class="panel-title"><h2>${t('Run a scenario','调整假设')}</h2>
          <button class="link" id="reset-lab">${icon('refresh',15)} ${t('Reset','重置')}</button></div>
        <div class="lab-section">
          <div class="lab-label"><label for="missed">${label}</label><output for="missed" id="k"></output></div>
          <input type="range" id="missed" min="0" step="1">
          <div class="lab-buttons"><button id="less" aria-label="${t('One fewer','减少一笔')}">−</button>
          <button id="jump"></button><button id="more" aria-label="${t('One more','增加一笔')}">+</button></div>
        </div>
        <div class="lab-section">
          <div class="lab-label"><label for="fees">${t('Trading fee multiplier','交易手续费倍数')}</label><output for="fees" id="fx"></output></div>
          <input type="range" id="fees" min="0" max="${Math.max(5,Math.min(20,Math.ceil(base.feeLimit??0)))}" step=".1" ${hasFees?'':'disabled'}>
          <small id="limit"></small>
        </div>
        <div class="compare" aria-live="polite" id="lab-compare"></div>
      </section>
    </div>
    <section class="panel lab-shares">
      <div><h2>${t('Share of winning P&L','大额盈利贡献')}</h2>
        <small>${t('Share of all positive trades by value. Pick a group to see the effect.','占全部盈利交易金额的比例，点击查看移除后的结果。')}</small></div>
      <div id="concentration"></div>
    </section>
    <section class="panel lab-ledger">
      <div class="panel-title"><h2 id="omitted-title"></h2><div class="lab-tools"><span id="omitted-sum"></span>
        <button class="link" id="locate">${t('Find the breakpoint trade','定位临界交易')}${icon('right',16)}</button></div></div>
      <div id="omitted"></div>
    </section>
    <details class="panel lab-notes">
      <summary>${t('How the breakpoint works','临界点怎么算？')}</summary>
      <p>${t('Change the fee on each trade first. Keep funding fixed, then rank the remaining winners by adjusted P&L. Ties follow the original close order. The breakpoint is the first number of largest winners you can remove to bring the sample to zero or below.',
        '先调整每笔交易的手续费，资金费保持不变。将调整后仍盈利的交易按净盈亏从高到低排列，同额按原平仓顺序排列。依次移除，直到总盈亏首次不大于零，此时移除的笔数就是临界点。')}</p>
      <p>${t('The comparison removes the same number of winners uniformly without replacement. The exact mean is total P&L minus the missed count times the average winning amount. Losses and flat trades stay in both scenarios.',
        '对照组只从盈利交易中等概率、不重复地移除相同笔数。平均剩余盈亏等于总盈亏减去移除笔数乘以平均单笔盈利。两组都保留全部亏损和持平交易。')}</p>
      <p>${t('Removing a trade also removes its own fees and funding. The model holds all other trades fixed. It cannot predict returns or tell whether your strategy is overfit. Trend strategies can depend on a few large winners by design.',
        '移除一笔交易也会移除它的手续费和资金费，其他交易固定不变。结果仅衡量历史盈利集中度，无法预测收益或判断是否过拟合。有些趋势策略本就依赖少数大额盈利。')}</p>
    </details>`;

    function draw() {
      if (!root.isConnected) return;
      plot(part('cliff-chart'),model,chosen??model.threshold,t,pick);
    }
    function ledger(k) {
      part('omitted-title').textContent = t('Which trades did you miss?','具体错过了哪些交易？');
      part('omitted-sum').textContent = t('Profit removed ','移除盈利合计 ')+fmt(model.at(k).removed);
      if (k===0) {
        part('omitted').innerHTML = `<p>${model.winners?t('No trades removed. Move the slider to inspect individual winners.','当前保留了全部交易，移动滑块可查看被移除的盈利交易。'):
          t('No profitable trades at this fee level.','当前手续费下没有盈利交易。')}</p>`;
        return;
      }
      const last = Math.min(start+size,k);
      const headings = ['#',t('Closed at (UTC)','平仓时间 (UTC)'),t('Symbol','交易对'),t('Side','方向'),
        t('Original P&L','原始盈亏'),t('Adjusted P&L','调整后盈亏'),t('P&L left','剩余盈亏')];
      let html = '';
      for (let i=start;i<last;i++) {
        const row = trades[model.order[i]];
        const result = model.at(i+1);
        const adjusted = row.net-(factor-1)*row.fee;
        html += `<tr class="${i+1===model.threshold?'at-cut':''}"><td>${i+1}</td><td>${full(row.time)}</td><td><b>${row.symbol}</b></td><td>${sideName(row.side)}</td>
          <td>${fmt(row.net)}</td><td>${fmt(adjusted)}</td><td>${amount(result.remaining)}</td></tr>`;
      }
      part('omitted').innerHTML = `<div class="scroll"><table><thead><tr>${headings.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${html}</tbody></table></div>
        ${k>size?`<div class="pagination"><span>${start+1} – ${last} / ${k}</span>
        <button class="btn" id="prior" ${start===0?'disabled':''}>${t('Previous','上一页')}</button>
        <button class="btn" id="after" ${last===k?'disabled':''}>${t('Next','下一页')}</button></div>`:''}`;
      if (k>size) {
        part('prior').onclick=()=>{start-=size;ledger(k);};
        part('after').onclick=()=>{start+=size;ledger(k);};
      }
    }

    function update() {
      const {total,at,winners,threshold} = model;
      if (chosen!==null) chosen = Math.min(winners,chosen);
      const k = chosen??threshold;
      const {remaining,randomMean} = at(k);
      part('k').textContent = k+' / '+winners;
      part('locate').hidden = !threshold;
      part('missed').max = winners;
      part('missed').value = k;
      part('missed').disabled = !winners;
      part('less').disabled = !k;
      part('more').disabled = k===winners;
      part('jump').textContent = t('Breakpoint','临界点')+' · '+threshold;
      part('jump').disabled = !winners;
      part('fees').value = factor;
      part('fx').textContent = hasFees ? factor.toFixed(1)+'×' : '—';
      part('share-card').hidden = total<=0;
      const limitX = focusEnd(threshold);
      if (k>limitX) expanded=true;
      part('scale').textContent = expanded ? t('Zoom in','放大临界点') : t('All winners','查看全部');
      part('scale').hidden = winners<=limitX || threshold===0;
      const wording = at(threshold).remaining===0 ? t('breaks even','恰好打平') : t('turns negative','转为亏损');
      const headline = t(`Miss the top <em>${threshold}</em> and P&L ${wording}.`,
        `错过最赚的 <em>${threshold}</em> 笔交易，${wording}`);
      const prev = at(Math.max(0,threshold-1)).remaining;
      const evidence = threshold===1
        ? t(`Without the single largest win, P&L goes from ${fmt(total)} to ${fmt(at(1).remaining)}.`,
          `仅去掉最大一笔盈利，总盈亏就从 ${fmt(total)} 变为 ${fmt(at(1).remaining)}。`)
        : t(`After missing the top ${threshold-1}, ${fmt(prev)} remains. One more brings it to ${fmt(at(threshold).remaining)}.`,
          `错过前 ${threshold-1} 笔还剩 ${fmt(prev)}，再错过一笔就变成 ${fmt(at(threshold).remaining)}。`);
      const nonpositive = total<0 ? t('Already below break-even','当前样本已亏损') : t('Already at break-even','当前样本正好打平');
      part('lab-result').innerHTML = total>0 ? `<h2>${headline}</h2><p>${evidence}</p>` :
        `<h2>${nonpositive}</h2><p>${t('P&L with no trades missed','未错过任何交易时的盈亏')} ${fmt(total)} · ${t('No profit to remove.','没有正利润可供消耗。')}</p>`;
      const limit = base.feeLimit;
      const limitText = limit===null ? '' : (limit>=10000?limit.toExponential(2):limit.toFixed(2))+'×';
      part('limit').textContent = !hasFees ?
        t('No separate positive fees to adjust.','没有单列的正手续费可供调整。') :
        limit ? t('All trades kept · Break-even at ≈ '+limitText,'保留全部交易，约 '+limitText+' 手续费时打平') :
        t('Uses the recorded fee for each trade.','按每笔实际记录的手续费调整。');
      const row = (label,v,cls='') => `<div class="${cls}"><span>${label}</span>${amount(v)}</div>`;
      part('lab-compare').innerHTML = row(t('All trades kept','保留全部交易'),total)+
        row(t('Miss top '+k,'错过前 '+k+' 笔'),remaining,'largest')+
        row(t('Random '+k+' · mean','随机错过 '+k+' 笔均值'),randomMean,'random');
      const groups = [...new Set([1,5,Math.ceil(winners*.1),k].filter(i=>i>0 && i<=winners))].sort((a,b)=>a-b);
      part('concentration').innerHTML = groups.length ? groups.map(i=>{
        const share=(100*model.share(i)).toFixed(2)+'%';
        return `<button aria-pressed="${i===k}" data-rank="${i}"><span>${t('Top '+i,'前 '+i+' 笔')}</span>
          <b>${share}</b><i style="width:${share}"></i></button>`;
      }).join('') : `<small>${t('No winners','无盈利交易')}</small>`;
      start=0;
      ledger(k);
      draw();
    }

    function pick(value) {
      if (chosen===value) return;
      chosen=value;
      update();
    }
    part('concentration').onclick=e=>{
      const item=e.target.closest('[data-rank]');
      if(!item) return;
      const rank=Number(item.dataset.rank);
      pick(rank);
      part('concentration').querySelector('[data-rank="'+rank+'"]')?.focus({preventScroll:true});
    };
    part('jump').onclick=()=>{expanded=false;chosen=null;update();};
    part('locate').onclick=()=>{
      if ((chosen??model.threshold)<model.threshold) pick(null);
      start=size*Math.floor((model.threshold-1)/size);
      ledger(chosen??model.threshold);
      part('omitted').querySelector('.at-cut')?.scrollIntoView({block:'center',inline:'nearest'});
    };
    part('more').onclick=()=>pick((chosen??model.threshold)+1);
    part('less').onclick=()=>pick((chosen??model.threshold)-1);
    part('missed').oninput=e=>pick(Number(e.target.value));
    part('scale').onclick=()=>{expanded=!expanded;if(!expanded) chosen=null;update();};
    part('fees').oninput=e=>{
      factor = Number(e.target.value);
      model = factor===1 ? base : globalThis.TradeBreakpoint.analyze(trades,factor);
      update();
    };
    part('reset-lab').onclick=()=>{reset();model=base;update();};
    part('share-card').onclick=()=>showCard(model,chosen??model.threshold,context);
    update();
    return draw;
  }
  globalThis.TradeLab = { invite, mount, reset };
})();
