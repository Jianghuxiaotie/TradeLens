(() => {
  'use strict';

  const dayLabel = day=>new Date(day*86400000).toISOString().slice(0,10);
  const gap = (x,y)=>Math.abs(x-y)<=64*Number.EPSILON*Math.max(1,Math.abs(x),Math.abs(y)) ? 0 : x-y;

  // Every day without a close carries its previous balance. Inspect only the
  // union of close days. A B-only close can set a new high or low for the mix.
  function analyze(primary,partner) {
    const {overlap,compare,valueAt} = globalThis.TradeCompare;
    const period=overlap([primary,partner]);
    if (!period) return {error:'disjoint'};
    const basis = item=>compare(item,period,globalThis.TradeMetrics.summarize);
    const a=basis(primary), b=basis(partner);
    if (!a.count || !b.count) return {error:'empty',period};
    if (a.opening<=0 || b.opening<=0) return {error:'opening',period};

    const days=new Set();
    for (const row of [a,b]) for (const point of row.points) {
      if (point.day>=period.start) days.add(point.day);
    }
    const paths = {
      primary:{peak:0,depth:0}, cash:{peak:0,depth:0}, mix:{peak:0,depth:0}
    };
    function record(path,value) {
      path.peak=Math.max(path.peak,value);
      path.depth=Math.max(path.depth,gap(path.peak,value)/(1+path.peak));
    }
    const episodes=[];
    let active=null,previousB=0, depleted=false;
    for (const day of [...days].sort((x,y)=>x-y)) {
      const av=valueAt(a,day), bv=valueAt(b,day);
      if (av<=-1 || bv<=-1) depleted=true;
      const peak=paths.primary.peak;
      record(paths.primary,av);
      record(paths.cash,av/2);
      record(paths.mix,(av+bv)/2);
      const loss=gap(peak,av);
      if (loss<=0) {
        if (active) active.recovery=day;
        active=null;
      } else {
        if (!active) {
          // Use the final UTC day at the high, even across a long flat span.
          active={peak:day-1,peakB:previousB,trough:day,recovery:null,depth:0};
          episodes.push(active);
        }
        const depth=loss/(1+peak);
        if (depth>active.depth) {
          active.depth=depth;
          active.trough=day;
          active.a=-loss;
          active.b=gap(bv,active.peakB);
          active.mix=(active.a+active.b)/2;
        }
      }
      previousB=bv;
    }
    episodes.sort((x,y)=>y.depth-x.depth || x.peak-y.peak);
    const helped=episodes.filter(e=>e.b>0).length;
    const hurt=episodes.filter(e=>e.b<0).length;
    return {period,paths,episodes,helped,hurt,depleted};
  }

  const escape = value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const selections=new WeakMap();
  const pageSize=8;
  const number = value=>value.toLocaleString('en-US');
  const direction = value=>value>0?'pos':value<0?'neg':'';
  const percent = value=>{
    const amount=Math.abs(value)*100;
    return amount>0 && amount<.01?amount.toLocaleString('en-US',{maximumSignificantDigits:2}):
      amount.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  };

  function mount(root,{t,icon,datasets,activeId,onAdd}) {
    const select = key=>root.querySelector('#rescue-'+key);
    const add=`<button class="btn" id="rescue-add">${icon('upload',16)}${t('Add report','添加报告')}</button>`;
    if (datasets.length<2) {
      root.innerHTML=`<section class="panel rs-empty"><h2>${t('Compare two reports','对比两份报告')}</h2>
        <p>${t('Import another account or strategy with overlapping dates to study drawdowns together.','请导入第二份有共同日期的账户或策略报告，以分析它们在回撤期间的表现。')}</p>${add}</section>`;
      select('add').onclick=onAdd;
      return;
    }
    const active=datasets.find(row=>row.id===activeId) || datasets[0];
    const state=selections.get(active.trades) || {a:active.id,b:null,index:0};
    const locate=id=>datasets.find(item=>item.id===id);
    if (!locate(state.a)) state.a=active.id;
    if (!locate(state.b) || state.b===state.a) {
      state.b=datasets.find(item=>item.id!==state.a).id;
      state.index=0;
    }
    selections.set(active.trades,state);
    const pp=value=>(value<0?'−':value>0?'+':'')+percent(value)+t(' pp',' 个百分点');
    const pct=value=>percent(value)+'%';
    const menu=(key,label)=>`<label><span>${label}</span><span class="select">
      <select id="rescue-${key}">${datasets.map((item,i)=>`<option value="${item.id}" ${item.id===state[key]?'selected':''}>${i+1}. ${escape(item.account)} · ${escape(item.strategy)}</option>`).join('')}</select>
      ${icon('down',14)}</span></label>`;
    root.innerHTML=`<section class="panel rs-controls">
      ${menu('a',t('A · Primary','A · 主策略'))}
      <button class="btn" id="rescue-swap">${icon('trades',16)}${t('Swap','互换')}</button>
      ${menu('b',t('B · Partner','B · 搭配策略'))}${add}
    </section><div id="rescue-results"></div>`;
    let result;

    const methods=`<details class="panel rs-method"><summary>${t('How windows and drawdowns are calculated','窗口和回撤怎么算？')}</summary>
      <p>${t('Use only shared UTC dates. Each series starts at its own balance just before the first shared date. Carry the last balance across days with no closes. Only daily realized balances count, so intraday losses and open positions are invisible.',
      '只取共同 UTC 日期，分别以共同首日零点前的余额为基准。无平仓日沿用前值，只看日末平仓余额，无法看到日内回撤和持仓浮亏。')}</p>
      <p>${t('Each A drawdown starts at the last day at a running high. Use its first deepest day and the first later day back at or above that high. An unfinished drawdown uses the lowest day seen so far.',
      '每轮以 A 跌破历史高点前最后一个处于高位的日末为起点，取首次触及最低余额的日期为低点，首次回到原高点或以上为修复日。尚未修复时取已知低点。')}</p>
      <p>${t('Window changes are differences in cumulative return, in percentage points of each opening balance. Positive B offsets some or all of A’s loss. Negative B adds to it. The 50/50 mix averages the changes without rebalancing. Cash earns zero. Each full-period drawdown uses its own running peak as the denominator.',
      '窗口变动为两端累计收益率之差，按各自共同期初余额折算为百分点。B 为正抵消部分或全部损失，为负加剧损失。组合各投入一半期初资金，不调仓，现金收益按零计算。全期最大回撤分别以各曲线自身的历史高点为分母。')}</p>
      <p>${t('This historical comparison fixes every recorded trade. It ignores transfers, margin calls and changes in execution. A protective period does not establish future protection.',
      '历史对照固定每笔已记录的盈亏，不模拟出入金、强平或成交变化。历史上的保护作用无法保证未来也会出现。')}</p>
    </details>`;

    function selectedWindow() {
      const {episodes,period}=result;
      if (!episodes.length) return `<section class="panel rs-empty"><h2>${t('No drawdown windows for A','A 没有发生日末回撤')}</h2>
        <p>${t('The primary daily balance never fell below its previous high. Swap A and B to examine the other direction.','共同日期内，主策略日末余额从未低于历史高点。可互换 A 和 B，检查另一方向。')}</p></section>`;
      const e=episodes[state.index];
      const date=day=>day<period.start?t('Opening','期初'):dayLabel(day);
      const recovery=episode=>episode.recovery===null?t('Unrecovered','尚未修复'):dayLabel(episode.recovery);
      const role=value=>value>0?t('Offset','抵消'):value<0?t('Added loss','加剧'):t('Flat','持平');
      const title=e.b>0?t('B offset '+pct(e.b/-e.a)+' of A’s loss','B 抵消了 A 损失的 '+pct(e.b/-e.a)):
        e.b<0?t('B added to A’s loss','B 在 A 回撤时也出现亏损'):t('B was flat during A’s decline','A 回撤期间，B 的收益持平');
      const max=Math.max(-e.a,Math.abs(e.b));
      const bar=(label,v)=>{
        const width=Math.abs(v)/max*50;
        return `<div class="rs-bar"><span>${label}</span><div><i class="${direction(v)}" style="left:${v<0?50-width:50}%;width:${width}%"></i></div>
          <b class="${direction(v)}">${pp(v)}</b></div>`;
      };
      const start=state.index-state.index%pageSize;
      const end=Math.min(start+pageSize,episodes.length);
      const ledger=episodes.slice(start,end).map((episode,i)=>{
        const index=i+start;
        return `<tr class="${index===state.index?'rs-active':''}"><td><button data-window="${index}" aria-pressed="${index===state.index}">#${index+1} ${icon('arrow',14)}</button></td>
          <td>${date(episode.peak)}</td><td>${date(episode.trough)}</td><td>${pct(episode.depth)}</td>
          <td class="${direction(episode.b)}">${pp(episode.b)}</td><td class="${direction(episode.b)}">${role(episode.b)}</td><td>${recovery(episode)}</td></tr>`;
      }).join('');
      return `<section class="panel rs-window">
        <div class="rs-sub"><span>#${state.index+1} · ${date(e.peak)} → ${date(e.trough)} UTC</span><span>${t('A recovery','A 修复')} · ${recovery(e)}</span></div>
        <h2>${title}</h2>
        ${bar(t('A · Primary','A · 主策略'),e.a)}
        ${bar(t('B · Partner','B · 搭配策略'),e.b)}
        ${bar(t('50/50 mix','等本金组合'),e.mix)}
        <p>${t('Change from A’s high to its low, in percentage points of each starting balance. The offset ratio compares equally funded positions.','以 A 高点至低点为同一窗口，按各自共同期初本金计变动百分点。抵消比例基于两边期初投入等额。')}</p>
      </section>
      <section class="panel table-panel rs-windows">
        <div class="panel-title"><h2>${t('Drawdown windows for A','主策略 A 的回撤区间')}</h2><small>${t('Select a rank to inspect · deepest first','按回撤从深到浅排序，点序号查看')}</small></div>
        <div class="scroll"><table><thead><tr>${[t('Rank','序号'),t('A peak','A 高点'),t('A trough','A 低点'),t('A drawdown','A 回撤'),t('B change','B 同窗变动'),t('B impact','B 作用'),t('A recovery','A 修复')].map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead>
          <tbody>${ledger}</tbody></table></div>
        ${episodes.length>pageSize?`<div class="pagination"><span>${start+1}–${end} / ${number(episodes.length)}</span>
          <button class="btn" id="rescue-prev" ${start?'':'disabled'}>${t('Previous','上一页')}</button>
          <button class="btn" id="rescue-next" ${end>=episodes.length?'disabled':''}>${t('Next','下一页')}</button></div>`:''}
      </section>`;
    }

    function render() {
      const primary=locate(state.a), partner=locate(state.b);
      result=analyze(primary,partner);
      const target=select('results');
      if (result.error) {
        const reasons={
          disjoint:t('No shared UTC dates. Select reports with overlapping dates.','没有共同 UTC 日期，请选择日期有交集的两份报告。'),
          empty:t('One report has no closes in the shared period.','其中一份报告在共同日期内没有平仓记录。'),
          opening:t('Both balances must be positive at the start of the shared period.','共同区间开始时，两边期初余额都需要大于零。')
        };
        target.innerHTML=`<div class="panel rs-empty">${reasons[result.error]}</div>`;
        return;
      }
      const {period,paths,episodes,helped,hurt,depleted}=result;
      if (state.index>=episodes.length) state.index=0;
      const notes=[t('Daily realized balances only. Check that both reports include comparable fees and funding.','仅统计日末平仓余额，请核对两份账单的手续费和资金费口径。')];
      if (primary.demo || partner.demo) notes.push(t('Demo variants share a synthetic ledger and are not independent strategies.','演示策略来自同一份合成账单，彼此不独立。'));
      if (primary.beforeFunding || partner.beforeFunding) notes.push(t('At least one report omits funding.','至少一份报告未计入资金费。'));
      if (primary.netOnly || partner.netOnly) notes.push(t('At least one report lacks a cost breakdown.','至少一份报告只有净盈亏，缺少成本明细。'));
      if (depleted) notes.push(t('A balance reached zero or below. No liquidation rules are modeled.','有日末余额降至零或以下，未模拟强平。'));
      const stat=(label,v)=>`<div><span>${label}</span><strong>${pct(v)}</strong></div>`;
      const diff=gap(paths.mix.depth,paths.cash.depth);
      const comparison=diff===0?t('The mix matched the cash benchmark’s maximum drawdown.','组合与现金对照的最大回撤相同。'):
        diff<0?t('Adding B instead of cash reduced maximum drawdown by '+pp(-diff).slice(1)+'.','用 B 替代现金，最大回撤减少 '+pp(-diff).slice(1)+'。'):
        t('Adding B instead of cash increased maximum drawdown by '+pp(diff).slice(1)+'.','用 B 替代现金，最大回撤增加 '+pp(diff).slice(1)+'。');
      target.innerHTML=`<section class="rs-hero">
        <small>${dayLabel(period.start)} – ${dayLabel(period.end)} UTC · ${t('Daily maximum drawdown','日末最大回撤')}</small>
        <h2>${t('A had '+number(episodes.length)+' drawdowns. B helped in '+number(helped)+' and added losses in '+number(hurt)+'.',
        'A 发生 '+number(episodes.length)+' 轮回撤，B 有 '+number(helped)+' 轮抵消损失，'+number(hurt)+' 轮加剧损失。')}</h2>
        <div class="rs-stats">${stat(t('A only','只持有 A'),paths.primary.depth)}
        ${stat(t('50% A + 50% cash','50% A + 50% 现金'),paths.cash.depth)}
        ${stat('50% A + 50% B',paths.mix.depth)}</div>
        <p>${comparison} ${t('Equal starting allocations. No rebalancing.','期初等额投入，期间不调仓。')}</p>
      </section><p class="rs-warnings">${notes.join(' ')}</p>
      <div id="rescue-detail">${selectedWindow()}</div>${methods}`;
    }

    root.onchange=({target})=>{
      if (!['rescue-a','rescue-b'].includes(target.id)) return;
      const key=target.id==='rescue-a'?'a':'b',other=key==='a'?'b':'a';
      if (+target.value===state[other]) {
        state[other]=state[key];
        select(other).value=state[other];
      }
      state[key]=+target.value;
      state.index=0;
      render();
    };
    root.onclick=event=>{
      const button=event.target.closest('button');
      if (!button || button.disabled) return;
      if (button.id==='rescue-add') return onAdd();
      if (button.id==='rescue-swap') {
        [state.a,state.b]=[state.b,state.a];
        select('a').value=state.a;
        select('b').value=state.b;
        state.index=0;
        return render();
      }
      if (button.dataset.window!==undefined) state.index=+button.dataset.window;
      else if (button.id==='rescue-prev'||button.id==='rescue-next') {
        state.index+= (button.id==='rescue-next'?pageSize:-pageSize)-state.index%pageSize;
      } else return;
      select('detail').innerHTML=selectedWindow();
      root.querySelector('[data-window="'+state.index+'"]').focus({preventScroll:true});
      if (root.querySelector('.rs-window').getBoundingClientRect().top<0) {
        root.querySelector('.rs-window').scrollIntoView({block:'start'});
      }
    };
    render();
  }
  globalThis.TradeRescue={analyze,mount};
})();
