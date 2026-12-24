(() => {
  'use strict';
  const engine = globalThis.TradeReplay;
  const {difference} = engine;
  const pageSize = 12;
  const sessions = new WeakMap();
  const num = v => v.toLocaleString('en-US');
  const escape = s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

  function mount(root,{trades,t,icon,signed,full,netOnly,beforeFunding}) {
    // A language switch reuses the exact same selected trade array.
    if (!sessions.has(trades)) sessions.set(trades,{n:2,k:1,tab:'miss',filter:'all',cursor:0});
    const state = sessions.get(trades);
    const size = trades.length;
    const el = name=>root.querySelector('#replay-'+name);
    const tabs = [['miss',t('Miss a trade','漏掉一笔')],['fee',t('Gross vs net','盈亏口径')],['pause',t('Cost of pausing','停手的代价')]];
    const options = (total,value)=>Array.from({length:total},(_,i)=>`<option ${value===i+1?'selected':''}>${i+1}</option>`).join('');
    const control = (key,label,total)=>`<label class="select"><select id="replay-${key}" aria-label="${label}">${options(total,state[key])}</select>${icon('down',14)}</label>`;
    const warnings = [];
    if (beforeFunding) warnings.push(t('Funding excluded.','未计资金费。'));
    if (size<30) warnings.push(t('Small sample. Use for individual checks only.','样本较少，仅适合逐笔核查。'));
    const overlap = trades.findIndex((r,i)=>i && Number.isFinite(r.entryTime) && r.entryTime<trades[i-1].time);
    if (overlap>=0) warnings.push(t(
      'Trade #'+num(overlap+1)+' opened before #'+num(overlap)+' closed. This order assumes information unavailable at entry. Use only for sensitivity checks.',
      '第 '+num(overlap+1)+' 笔开仓时，第 '+num(overlap)+' 笔还没平仓。当时无法根据它的结果决定是否停手，本页只用于敏感性分析。'));
    if (trades.some((trade,i)=>i && trade.time===trades[i-1].time)) {
      warnings.push(t('Tied closes use file order. Their order can change results.','同一时刻的平仓按原顺序处理，顺序变化可能改变结果。'));
    }

    root.innerHTML=`<div class="rp-head">
      <div class="rp-tabs" role="group" aria-label="${t('Replay mode','重放方式')}">
        ${tabs.map(([key,label])=>`<button data-replay-tab="${key}">${label}</button>`).join('')}
      </div>
      <div class="rp-rule">${t('Loss streak','连亏')} ${control('n',t('Consecutive losses','连续亏损笔数'),4)}
        ${t('→ Skip next','笔，跳过')} ${control('k',t('Opportunities to skip','跳过笔数'),5)}
        ${t('','笔')}</div>
    </div>
    <p class="rp-hint">${icon('info',15)}${t('Replay '+num(size)+' opportunities in close order. Each trade is assumed to finish before the next starts.','按平仓顺序重放 '+num(size)+' 次机会，假设上一笔结束后才开始下一笔。')}</p>
    ${warnings.length?`<p class="rp-warning">${warnings.join(' ')}</p>`:''}
    <section class="rp-hero" id="replay-result" aria-live="polite"></section>
    <div id="replay-content"></div>
    <details class="panel rp-method"><summary>${t('Rules, assumptions and limits','规则、假设与数据限制')}</summary>
      <p>${t('The loss count starts at zero for this date range. Only executed losses count. A win, flat close or completed pause resets the count. A missed trade preserves it. All symbols share a count across calendar days.','所选区间从零开始计数，只累计实际执行的亏损。盈利、持平或完成一次暂停后归零，额外漏单保留连亏数。跨品种、跨日连续计数。')}</p>
      <p>${t('Use an unfiltered opportunity log when available. A closed-trade file cannot reveal blocked signals, entry order or overlapping exposure. This replay holds trades and recorded amounts fixed. It ignores reinvestment, open losses, liquidation, slippage changes and replacement orders.','优先使用未经暂停筛选的候选机会序列。仅凭平仓记录无法还原被拦截的信号、入场顺序和持仓重叠。固定其余交易及金额，不推演再投资、浮亏、强平、滑点变化或替代订单。')}</p>
      <p>${t('Costs include reported fees and signed funding. Missing optional cost columns default to zero. Both rules settle using the same recorded net P&L. Check your export before comparing.','按记录扣除手续费并计入带符号的资金费，缺失的可选成本列按零处理。两种规则均用同一笔净盈亏结算，请先核对账单。')}</p>
      <p>${t('The first example is selected in hindsight by largest absolute downstream effect, earliest on ties. Adjusting settings on the same trades is exploratory. Use fresh data to test a rule. Amounts are rounded for display.','默认事后挑出后续影响绝对值最大的一笔，并列取最早者。在同一批数据上调参只能用于探索，请用新数据检验规则。金额显示有舍入。')}</p>
      <p>${t('The timing check rotates the full take/skip sequence and preserves its count. A rotation can split a pause at the ends. Above six million comparisons we sample evenly spaced offsets. Rotations are related and cannot establish statistical significance.','时点对照将全部执行与暂停标记循环平移，保留执行总笔数，首尾可能切开暂停段。超过 600 万次比较时，均匀选取一部分位移。各方案相关，不能用于判断统计显著性。')}</p>
    </details>`;

    const fmt = value=>{
      if (!value || Math.abs(value)>=.01) return signed(value);
      return (value<0?'−':'+')+'$'+Math.abs(value).toLocaleString('en-US',{maximumSignificantDigits:3});
    };
    const cash = value=>`<b class="${value>0?'pos':value<0?'neg':''}">${fmt(value)}</b>`;
    const row = (label,value)=>`<div class="rp-row"><span>${label}</span><strong>${value}</strong></div>`;
    const stat = (label,value)=>`<div><span>${label}</span>${cash(value)}</div>`;
    const badge = (take,missing)=>missing?`<span class="rp-badge rp-miss">${t('Miss','漏单')}</span>`:
      take?`<span class="rp-badge rp-take">${t('Take','执行')}</span>`:`<span class="rp-badge">${t('Skip','暂停')}</span>`;
    function head(title,items,note,operator='+') {
      el('result').innerHTML=`<h2>${title}</h2><div class="rp-equation">${items[0]}<i>${operator}</i>${items[1]}<i>=</i>${items[2]}</div><p>${note}</p>`;
    }
    function pager(length) {
      if (length<=pageSize) return '';
      const end=state.cursor+pageSize;
      return `<div class="pagination"><span>${state.cursor+1}–${Math.min(end,length)} / ${num(length)}</span>
        <button class="btn" id="replay-back" ${state.cursor===0?'disabled':''}>${t('Previous','上一页')}</button>
        <button class="btn" id="replay-next" ${end>=length?'disabled':''}>${t('Next','下一页')}</button></div>`;
    }
    const page = list=>list.slice(state.cursor,state.cursor+pageSize);
    const table = (headers,body)=>`<div class="scroll"><table><thead><tr>${headers.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
    function ledger(list,a,b,first,second,focus=-1) {
      if (!list.length) return `<p class="rp-note">${t('Both rules make the same decisions.','两种规则的执行选择一致。')}</p>`;
      const compare=focus===-1;
      const columns=[t('Trade','序号'),t('Closed · UTC','平仓时间 · UTC')];
      if (compare) columns.push(t('Gross','毛盈亏'));
      columns.push(t('Net','净盈亏'),first,second,t('Change','差额'));
      return table(columns,page(list).map(i=>{
        const trade=trades[i],delta=(Number(b.take[i])-Number(a.take[i]))*trade.net;
        const hot=i===focus || compare && (trade.gross<0)!==(trade.net<0);
        return `<tr class="${hot?'rp-focus':a.take[i]!==b.take[i]?'rp-change':''}"><td>#${i+1}<small>${escape(trade.symbol)}</small></td>
          <td>${full(trade.time)}</td>${compare?'<td>'+fmt(trade.gross)+'</td>':''}<td>${fmt(trade.net)}</td>
          <td>${badge(a.take[i])}</td><td>${badge(b.take[i],i===focus)}</td><td>${delta?cash(delta):'—'}</td></tr>`;
      }).join(''))+pager(list.length);
    }

    function miss() {
      const {model,lists,selected,filter,n,k}=state;
      const {base,effects}=model;
      const effect=effects[selected], alt=engine.replay(trades,n,k,'net',selected);
      const {changed,downstream,delta,direct}=effect;
      const noChange=t('Total P&L is unchanged','总盈亏不变');
      const action=delta>0?t('P&L rises by ','总盈亏增加 '):t('P&L falls by ','总盈亏减少 ');
      const title=t('Miss trade #'+(selected+1)+' · ','漏掉第 '+(selected+1)+' 笔，')+
        (delta?action+fmt(Math.abs(delta)).slice(1):noChange);
      head(title,[stat(t('Direct effect','这一笔的直接影响'),direct),
        stat(t('Later decisions changed · '+num(changed),'后续 '+num(changed)+' 笔的影响'),downstream),
        stat(t('Total P&L change','总盈亏变化'),delta)],
        t('Baseline P&L on '+num(base.kept)+' trades is '+fmt(base.total)+'. With the prior loss count carried over, the replay ends at '+fmt(alt.total)+'.',
          '原规则执行 '+num(base.kept)+' 笔，盈亏 '+fmt(base.total)+'。漏单后保留之前的连亏计数，重新推演，盈亏 '+fmt(alt.total)+'。'));

      let end=selected;
      while(end<size-1 && alt.states[end+1]!==base.states[end+1]) end++;
      const list=[];
      for(let i=Math.max(0,selected-1);i<=end;i++) list.push(i);
      const first=list.find(i=>i>selected && base.take[i]!==alt.take[i]);
      const describe=value=>value<0?t('skip '+(-value)+' more','还要跳过 '+(-value)+' 笔'):
        t('loss count '+value,'已连亏 '+value+' 笔');
      const trace=first===undefined?t('All later decisions match.','后续执行选择没有变化。'):
        t('First change at #'+(first+1)+'. Baseline · '+describe(base.states[first])+'. Replay · '+describe(alt.states[first])+'.',
          '第 '+(first+1)+' 笔首次改变选择。原规则'+describe(base.states[first])+'，漏单后'+describe(alt.states[first])+'。');
      const rejoin=base.states[end+1]===alt.states[end+1]?
        t('States match again after #'+(end+1)+'.','第 '+(end+1)+' 笔后，计数重新一致。'):
        t('Counts still differ at the end.','截至最后一笔，两边计数仍不同。');
      const filters=[['all',t('All taken','所有执行')],['changed',t('Later changes','牵动后续')],['flip',t('Sign reversed','方向反转')]];
      const pos=lists[filter].indexOf(selected);
      return `<section class="panel rp-ledger"><div class="rp-tools">
        <div><h2>${t('Where do decisions diverge?','从哪一笔开始不同？')}</h2>
          <p>${t('Missing each trade separately changed later decisions in '+num(lists.changed.length)+' cases. The final effect reversed sign in '+num(lists.flip.length)+'.',
            '逐笔模拟漏单，'+num(lists.changed.length)+' 笔牵动后续，'+num(lists.flip.length)+' 笔的直接影响与最终影响方向相反。')}</p></div>
        <div class="rp-picker">
          <label class="select"><select id="replay-filter" aria-label="${t('Filter missed trades','筛选漏单结果')}">
          ${filters.map(([key,label])=>`<option value="${key}" ${filter===key?'selected':''} ${lists[key].length?'':'disabled'}>${label} · ${num(lists[key].length)}</option>`).join('')}
          </select>${icon('down',14)}</label>
          <div class="rp-cycle">
            <button class="btn" id="replay-left" aria-label="${t('Previous trade','上一笔')}" ${pos===0?'disabled':''}>‹</button>
            <input id="replay-choice" aria-label="${t('Trade number in this period','区间内的交易序号')}" type="number" min="1" max="${size}" value="${selected+1}">
            <button class="btn" id="replay-right" aria-label="${t('Next trade','下一笔')}" ${pos===lists[filter].length-1?'disabled':''}>›</button>
          </div>
          <button class="btn" id="replay-strong">${t('Largest ripple','最大连带影响')}</button>
        </div>
        </div>
        <p role="alert" class="rp-warning" id="replay-error" hidden></p>
        <div class="rp-trace">${trace} ${rejoin}</div>
        ${ledger(list,base,alt,t('Baseline','原规则'),t('Replay','漏单后'),selected)}
        <p class="rp-note">${t('Change is replay minus baseline. Trade numbers refer to this period. The default example has the largest absolute effect on later trades, selected in hindsight.',
          '差额按漏单后减去原规则计算。序号按当前日期范围排列。默认案例事后选取，展示后续影响绝对值最大的一笔。')}</p>
      </section>`;
    }

    function fee() {
      if(netOnly) {
        el('result').innerHTML=`<h2>${t('Gross P&L unavailable','只有净盈亏，无法还原毛盈亏')}</h2><p>${t('Import a statement with separate trading fees and funding to compare triggers.','需要单列手续费及资金费的账单才能比较两种触发口径。')}</p>`;
        return '';
      }
      const {base,gross}=state.model;
      const {indices,lossesChanged,decisionsChanged}=engine.compareCosts(trades,base,gross);
      head(t('Decisions changed by using net P&L · '+num(decisionsChanged),'用净盈亏判断连亏，有 '+num(decisionsChanged)+' 笔执行选择改变'),
        [stat(t('Net trigger','按净盈亏判断连亏'),base.total),stat(t('Gross trigger','按毛盈亏判断连亏'),gross.total),
          stat(t('Difference','两种口径的差额'),difference(base.total,gross.total))],
        t('Both paths settle at net P&L. Accounting for costs changes loss classification on '+num(lossesChanged)+' of '+num(size)+' opportunities.',
          '两边均按净盈亏结算，只改变连亏的判定方式。全部 '+num(size)+' 笔机会中有 '+num(lossesChanged)+' 笔在计入成本后改变了亏损判定。'),'−');
      return `<section class="panel rp-ledger"><h2>${t('When did costs move a pause?','成本在哪一步改变了暂停时点？')}</h2>
        <div class="rp-trace">${t('Purple marks a change in loss classification. Other rows show different counts or decisions. A skipped trade does not update the loss count.',
          '紫色行标出亏损判定改变的交易，同时列出计数或执行状态不同的行。暂停中的交易不参加连亏计数。')}</div>
        ${ledger(indices,gross,base,t('Gross trigger','毛触发'),t('Net trigger','净触发'))}
        <p class="rp-note">${t('The last column is the net-trigger result minus the gross-trigger result. Costs affect the count only when they change whether the trade lost money.',
        '差额按净触发减去毛触发计算。只有成本改变了是否亏损的判定，才会影响连亏计数。')}</p></section>`;
    }

    function pause() {
      const {base}=state.model;
      state.control??=engine.controls(trades,base);
      const {total,uniform,shifted,depth,baseDepth,betterBoth}=state.control;
      const {events,benefits,best,quarters}=engine.attribution(trades,base);
      const impact=difference(base.saved,base.missed),ratio=base.kept/size;
      head(t('Beneficial pauses · '+num(benefits)+' of '+num(events),'暂停 '+num(events)+' 次，其中 '+num(benefits)+' 次净影响为正'),
        [stat(t('Losses avoided','避开的亏损'),base.saved),stat(t('Profits missed','错过盈利的代价'),-base.missed),
          stat(t('Change vs all trades','相对全部执行'),impact)],
        t('All trades '+fmt(total)+'. With pauses '+fmt(base.total)+'. Skipped '+num(size-base.kept)+' and took '+num(base.kept)+'.',
        '原始序列盈亏 '+fmt(total)+'，暂停后 '+fmt(base.total)+'。跳过 '+num(size-base.kept)+' 笔，保留 '+num(base.kept)+' 笔。'));
      const beat=shifted.filter(v=>difference(v,base.total)>0).length;
      const span=best?'#'+(best.start+1)+(best.start===best.end?'':'–#'+(best.end+1)):'';
      const story=best?t('Skipping '+span+' contributed '+fmt(best.impact)+'. All other pauses together contributed '+fmt(difference(impact,best.impact))+'. Other triggers stay fixed for this attribution.',
        '跳过 '+span+' 的贡献最大，净省下 '+fmt(best.impact)+'。其余暂停合计贡献 '+fmt(difference(impact,best.impact))+'。这里只拆分贡献，保持其他触发时点不变。'):
        t('No pause produced a positive contribution.','本期没有净节省为正的暂停段。');
      const line=(label,count,total,dd,hot='')=>`<tr class="${hot}"><td>${label}</td><td>${num(count)}</td><td>${cash(total)}</td><td>${fmt(dd).replace(/^\+/,'')}</td></tr>`;
      const scale=(100*ratio).toFixed(2)+'%';
      return `<section class="panel"><h2>${t('Did drawdown shrink just because you traded less?','回撤变浅，只因为做得少吗？')}</h2>
        ${table([t('Scenario','情景'),t('Taken','执行笔数'),t('Net P&L','净盈亏'),t('Max cash drawdown','最大回撤金额')],
          line(t('All trades','全部执行'),size,total,depth)+line(t('Scale every trade to ','每笔缩放至 ')+scale,size,uniform,depth*ratio)+
          line(t('Pause after losses','连亏后暂停'),base.kept,base.total,baseDepth,'rp-focus'))}
        <p class="rp-note">${t('Drawdown is the largest peak-to-trough cash drop, starting at zero cumulative P&L. Scaling multiplies every outcome and cost by the fraction of trades taken. It does not equalize risk.',
        '从零开始累计净盈亏，回撤取累计高点到后续低点的最大金额差。第二行按保留笔数比例等比缩放全部盈亏和成本，不代表真实仓位或等风险。')}</p></section>
        <div class="rp-pair"><section class="panel"><h2>${t('Same number of trades','把交易次数减少到相同水平')}</h2>
          ${row(t('Random selection · mean','均匀随机保留同样笔数的期望'),cash(uniform))}
          ${row(t('Pause after losses','按连亏规则暂停'),cash(base.total))}
          ${row(t('Difference from mean','规则相对随机均值'),cash(difference(base.total,uniform)))}
          <p class="rp-note">${t('Equal inclusion probabilities give an exact mean of total P&L times the retained fraction. This controls trade count only.',
          '每笔等概率保留，期望等于原始总盈亏乘保留比例。仅控制交易笔数，无法控制持仓时长或资金暴露。')}</p>
        </section><section class="panel"><h2>${t('Same pauses, different timing','如果只改变暂停的时点')}</h2>
          ${shifted.length?row(t('Higher P&L','盈亏更高'),num(beat)+' / '+num(shifted.length))+
          row(t('Higher P&L and smaller drawdown','同时赚得更多且回撤金额更小'),num(betterBoth)+' / '+num(shifted.length)):
          `<p>${t('No trades skipped. No shifts needed.','没有被跳过的交易，无需错位对照。')}</p>`}
          <p class="rp-note">${t('Circularly shift all take/skip decisions. These dependent comparisons cannot estimate a future win rate.',
          '循环移动整条执行与暂停序列。各方案互相关联，数量占比不能解读为显著性或未来胜率。')}</p>
        </section></div>
        <section class="panel"><h2>${t('Did one pause carry the result?','结果是否靠某一段撑起来？')}</h2>
        <div class="rp-trace">${story}</div>
        ${table([t('Quarter','季度'),t('Skipped','跳过'),t('Losses avoided','避亏'),t('Profits missed','错过盈利'),t('Net impact','净影响')],
          page(quarters).map(q=>`<tr><td>${q.quarter}</td><td>${num(q.skipped)}</td><td>${fmt(q.saved)}</td><td>${fmt(q.missed)}</td><td>${cash(difference(q.saved,q.missed))}</td></tr>`).join(''))}
        ${pager(quarters.length)}
        <p class="rp-note">${t('Grouped by UTC closing quarter. Counts carry across quarters. This is an in-sample breakdown.',
        '按机会的 UTC 平仓季度归集，跨季度保留规则状态。这里用同一批已知数据拆分，不能当作样本外验证。')}</p></section>`;
    }

    function rebuild() {
      state.model=engine.analyze(trades,state.n,state.k);
      state.lists=engine.candidates(state.model.effects);
      state.control=null;
      state.selected=state.lists.strongest;
      state.filter='all';
      state.cursor=0;
    }
    function show(focus) {
      for (const button of root.querySelectorAll('[data-replay-tab]')) {
        button.setAttribute('aria-pressed',String(button.dataset.replayTab===state.tab));
      }
      el('content').innerHTML=state.tab==='miss'?miss():state.tab==='fee'?fee():pause();
      if (focus) root.querySelector('#'+focus)?.focus({preventScroll:true});
    }
    root.onchange=({target})=>{
      const key=target.id.replace('replay-','');
      if (key==='n'||key==='k') {
        state[key]=Number(target.value);
        rebuild();
      } else if(key==='filter'){
        state.filter=target.value;
        const choices=state.lists[state.filter];
        if (!choices.includes(state.selected)) state.selected=choices[0];
      } else if(key==='choice'){
        const i=target.valueAsNumber-1;
        if(!state.lists[state.filter].includes(i)){
          el('error').textContent=t('Trade skipped or outside the current filter. Use the arrow buttons.','该序号没有执行或不在当前筛选内。请用左右按钮切换。');
          el('error').hidden=false;
          target.value=state.selected+1;
          return;
        }
        state.selected=i;
      } else return;
      state.cursor=0;
      show(target.id);
    };
    root.onclick=event=>{
      const button=event.target.closest('button');
      if (!button || button.disabled) return;
      const key=button.id.replace('replay-','');
      if (button.dataset.replayTab) state.tab=button.dataset.replayTab;
      else if (key==='back'||key==='next') {
        state.cursor+=key==='back'?-pageSize:pageSize;
        show(button.id);
        return;
      } else if(key==='left'||key==='right'){
        const choices=state.lists[state.filter];
        state.selected=choices[choices.indexOf(state.selected)+(key==='left'?-1:1)];
      } else if(key==='strong'){
        state.filter='all';
        state.selected=state.lists.strongest;
      } else return;
      state.cursor=0;
      show(button.id);
    };
    if (!state.model) rebuild();
    show();
  }
  engine.mount=mount;
})();
