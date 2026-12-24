(() => {
  'use strict';
  const num = n=>n.toLocaleString('en-US');
  const pct = n=>(n*100).toFixed(1)+'%';
  const selected = new WeakMap();

  // Shortest non-empty interval with enough P&L, including any losses inside.
  // Keep candidate starting sums in increasing order for a linear scan.
  function shortest(sums,target,tolerance) {
    if (!(target>tolerance)) return null;
    let head=0,tail=0,best=null;
    const queue = new Uint32Array(sums.length);
    for (let end=0;end<sums.length;end++) {
      while (head<tail && sums[end]-sums[queue[head]]>=target-tolerance) {
        const start=queue[head++];
        const net=sums[end]-sums[start],count=end-start;
        if (!best || count<best.count || (count===best.count && net>best.net+tolerance)) best={start,end,net,count};
      }
      while (head<tail && sums[queue[tail-1]]>=sums[end]) tail--;
      queue[tail++]=end;
    }
    return best;
  }

  function scan(trades,length,byTime=false) {
    if(!trades.length || !Number.isSafeInteger(length) || length<1 || (!byTime && length>trades.length))
      throw new RangeError('Invalid window length.');
    const key=byTime?'entryTime':'time';
    if(byTime && trades.some(r=>!Number.isFinite(r.entryTime))) throw new RangeError('Entry time required.');
    const rows=byTime?[...trades].sort((a,b)=>a.entryTime-b.entryTime):trades;
    const sums=new Float64Array(rows.length+1);
    // Bound round-off from prefix subtraction so ties keep their first occurrence.
    let magnitude=0, correction=0;
    for(let i=0;i<rows.length;i++) {
      magnitude+=Math.abs(rows[i].net);
      const adjusted=rows[i].net-correction;
      sums[i+1]=sums[i]+adjusted;
      correction=(sums[i+1]-sums[i])-adjusted;
    }
    const tolerance=8*Number.EPSILON*magnitude;
    const total=Math.abs(sums.at(-1))<=tolerance?0:sums.at(-1);
    const windows=[];
    let high=0,low=0,end=0;
    for(let start=0;start<rows.length;start++) {
      if(byTime){
        const stamp=rows[start][key];
        if(start && rows[start-1][key]===stamp)continue;
        const stop=stamp+length*3600000;
        if(stop>rows.at(-1)[key])break;
        while(end<rows.length && rows[end][key]<stop) end++;
      }else{
        end=start+length;
        if(end>rows.length)break;
      }
      const net=sums[end]-sums[start];
      const i=windows.length;
      windows.push({start,end,count:end-start,net});
      if (net>windows[high].net+tolerance) high=i;
      if (net<windows[low].net-tolerance) low=i;
    }
    return {rows,windows,total,high,low,shortest:shortest(sums,total*.25,tolerance)};
  }

  function segment(trades,start,count) {
    let net=0,peak=0,depth=0,streak=0,longest=0;
    for (let i=start;i<start+count;i++) {
      const change=trades[i].net;
      net+=change;
      peak=Math.max(peak,net);
      depth=Math.max(depth,peak-net);
      streak=change<0?streak+1:0;
      longest=Math.max(longest,streak);
    }
    return {start,end:start+count,net,depth,longest};
  }

  function observe(trades,count) {
    if (!Number.isSafeInteger(count)||count<1||count>trades.length) throw new RangeError('Invalid observation size.');
    // Hold the latest block out. Align earlier disjoint blocks to its start.
    const recent=segment(trades,trades.length-count,count);
    const unused=trades.length%count,history=[];
    for(let i=unused;i<recent.start;i+=count)history.push(segment(trades,i,count));
    const metrics=['net','depth','longest'].map(key=>{
      if (!history.length) return {key};
      const ordered=history.map(b=>b[key]).sort((a,b)=>a-b);
      const tolerance=32*Number.EPSILON*Math.max(Math.abs(recent[key]),Math.abs(ordered[0]),Math.abs(ordered.at(-1)));
      const worse=ordered.filter(x=>key==='net'?x<=recent[key]+tolerance:x>=recent[key]-tolerance).length;
      const mid=ordered.length>>1;
      return {key,worse,median:(ordered[mid]+ordered[(ordered.length-1)>>1])/2,
        extreme:key==='net'?ordered[0]:ordered.at(-1),
        flag:history.length>=10 && worse/history.length<=.1};
    });
    return {recent,unused,history,metrics};
  }

  function chart(values,active,title) {
    const size=Math.min(116,values.length);
    // Compress long series by retaining the largest absolute change per group.
    const index=Array.from({length:size},(_,i)=>Math.ceil(i*values.length/size));
    let peak=0;
    values.forEach((v,i)=>{
      peak=Math.max(peak,Math.abs(v));
      const group=Math.floor(i*size/values.length);
      if(Math.abs(v)>Math.abs(values[index[group]]))index[group]=i;
    });
    index[Math.floor(active*size/values.length)]=active;
    const width=700/size;
    return `<svg class="win-chart" role="img" aria-label="${title}" viewBox="0 0 700 136" preserveAspectRatio="none">
      <path d="M0 8H700M0 128H700" stroke="#ffffff31" stroke-dasharray="3 4"/>
      <path d="M0 68H700" stroke="#ffffff80"/>
      ${index.map((id,i)=>{
        const value=values[id],h=peak?60*Math.abs(value)/peak:0;
        const color=id===active?'#ffd090':value<0?'#fd90a7':'#50dfc3';
        const bar=Math.min(40,width*.84);
        return `<rect x="${width*(i+.5)-bar/2}" y="${value>0?68-h:68}" width="${bar}" height="${h}" fill="${color}" rx="1"/>`;
      }).join('')}</svg>`;
  }

  const panel = (title,rows)=>`<section class="panel win-summary"><h2>${title}</h2>${rows.map(([name,v])=>
    `<div class="value-row"><span>${name}</span><b>${v}</b></div>`).join('')}</section>`;
  const choices=(list,current)=>list.map(([k,v])=>`<option value="${k}" ${current===k?'selected':''}>${v}</option>`).join('');
  const cash=(value,signed)=>Math.abs(value)<1e-9?'$0.00':signed(value);
  const range=(label,key,options,current)=>`<label>${label}<select id="win-${key}">${choices(options,current)}</select></label>`;
  const downtick = (v,signed)=>cash(-v,signed);
  const advice=(t,beforeFunding)=>beforeFunding?t(' Funding is excluded.',' 未计资金费。'):'';

  function outage(root,{trades,t,full,signed,beforeFunding}) {
    const allowTime=trades.every(x=>Number.isFinite(x.entryTime));
    const state=selected.get(trades)??{length:Math.min(5,trades.length),hours:24,byTime:false};
    selected.set(trades,state);
    const $=s=>root.querySelector(s);
    let out;
    function render(){
      const {byTime,hours,length}=state;
      out=scan(trades,byTime?hours:length,byTime);
      const {windows,total,high,low,shortest}=out;
      const controls=[[false,t('Consecutive closes','连续平仓')]];
      if(allowTime) controls.push([true,t('Entries by time','按开仓时间')]);
      const lengthLabel=byTime?t('Hours offline','停机小时数'):t('Missed closes','错过的平仓笔数');
      root.innerHTML=`<section class="panel win-tools">
        ${range(t('Window','窗口口径'),'mode',controls,byTime)}
        <label>${lengthLabel}<input id="win-length" type="number" min="1" step="1" max="${byTime?8760:trades.length}" value="${byTime?hours:length}"></label>
        <button class="btn primary" id="win-run">${t('Scan windows','遍历窗口')}</button>
        <p>${byTime?t('Starts at each distinct entry. End excluded. Only intervals ending by the last recorded entry count.','从每个不同的开仓时点开始，不含终点。仅计终点不晚于最后一次开仓的窗口。'):
          allowTime?t('Switch to entry time to test an outage in hours.','切换到按开仓时间，可模拟停机几小时。'):
          t('Close order only. Supply entryTime for every trade or import complete fills for hourly outages.','仅按平仓顺序分析。每笔补充 entryTime 或导入完整逐笔成交后，可按小时模拟停机。')}</p>
      </section>`;
      $('#win-mode').onchange=e=>{state.byTime=e.target.value==='true';state.pick=null;render();};
      function run(){
        const input=$('#win-length');
        if(!input.reportValidity())return;
        state[byTime?'hours':'length']=input.valueAsNumber;
        state.pick=null;render();
      }
      $('#win-length').required=true;
      $('#win-length').onkeydown=e=>{if(e.key==='Enter')run();};
      $('#win-run').onclick=run;
      if (!windows.length) {
        root.insertAdjacentHTML('beforeend',`<section class="panel">${t('No fully observed interval. Try a shorter duration or use consecutive closes.','没有覆盖完整时长的窗口，请缩短时长或改用连续平仓。')}</section>`);
        return;
      }
      state.pick??=high;
      const first=windows[high],last=windows[low];
      const summary=[
        [t('All trades','全部交易'),cash(total,signed)],
        [t('Lowest P&L left','错过后最少剩余'),cash(total-first.net,signed)],
        [t('Highest P&L left','错过后最多剩余'),cash(total-last.net,signed)],
        [t('Shortest run earning 25% of net','贡献净利润 25% 的最短连续笔数'),shortest?
          byTime?num(shortest.count):`<button class="link" id="win-find">${num(shortest.count)} ${t('trades · inspect','笔 · 定位')}</button>`:'—']
      ];
      root.insertAdjacentHTML('beforeend',`<div class="win-grid">
        <section class="win-hero"><h2>${t('How much could one gap cost?','连续缺席一段，会少赚多少？')}</h2>
        <p>${num(windows.length)} ${t('overlapping windows · change in total P&L if missed','个可重叠窗口 · 缺席后总盈亏的变化')}</p>
        <div id="win-plot"></div>
        <div class="win-key"><span>${t('Earlier','较早')}</span><b>${t('Selected','当前窗口')}</b><span>${t('Later','较晚')}</span></div>
        </section>${panel(t('Range of outcomes','结果范围'),summary)}
      </div><section class="panel win-detail"><div class="panel-title"><h2 id="win-title"></h2><div class="segment">
        <button id="win-worst">${t('Most costly','损失最大')}</button><button id="win-best">${t('Most helpful','最有利')}</button></div></div>
        <input type="range" min="0" max="${windows.length-1}" id="win-start" aria-label="${t('Window number','窗口序号')}">
        <div id="win-close" aria-live="polite"></div>
      </section>
      <p class="win-note">${t('Each window removes recorded net outcomes while holding all other trades fixed. The random comparison removes the same count uniformly from all trades. Overlapping windows are not independent observations. The graph condenses long series.','窗口只移除命中记录的净盈亏，其他交易固定。随机对照从全部交易等概率移除相同笔数。重叠窗口不能当独立样本。长序列图形经过压缩。')}
      ${t('Hourly mode uses only entries in this close-date selection. No reconstruction of orders, outages or missed exits.','按小时模式只使用所选平仓范围内的开仓记录，无法还原真实订单、故障与漏平仓。')+advice(t,beforeFunding)}</p>`);
      const values=windows.map(w=>-w.net);
      function pick(id){
        state.pick=id;
        const w=windows[id],a=out.rows[w.start],b=out.rows[w.end-1];
        const left=byTime?a.entryTime:a.time,right=byTime?left+hours*3600000:b.time;
        $('#win-start').value=id;
        $('#win-worst').setAttribute('aria-pressed',id===high);
        $('#win-best').setAttribute('aria-pressed',id===low);
        $('#win-title').textContent=t('Window ','窗口 ')+num(id+1)+' / '+num(windows.length);
        $('#win-plot').innerHTML=chart(values,id,t('P&L impact in time order','按时间排序的缺席影响'));
        $('#win-close').innerHTML=`<p>${full(left)} – ${full(right)} UTC · ${num(w.count)} ${t('trades','笔交易')}</p>
          <div class="win-cells">${[[t('Change if missed','缺席影响'),downtick(w.net,signed)],
          [t('Remaining P&L','剩余盈亏'),cash(total-w.net,signed)],
          [t('Random omissions · mean left','随机错过后平均剩余'),cash(total*(1-w.count/trades.length),signed)]]
          .map(([a,b])=>`<div><small>${a}</small><b>${b}</b></div>`).join('')}</div>`;
      }
      $('#win-start').oninput=e=>pick(+e.target.value);
      if ($('#win-find')) $('#win-find').onclick=()=>{
        state.length=shortest.count;
        state.pick=shortest.start;
        render();
        $('#win-start').focus();
      };
      $('#win-worst').onclick=()=>pick(high);
      $('#win-best').onclick=()=>pick(low);
      pick(state.pick);
    }
    render();
  }

  function watch(root,{trades,t,full,signed,beforeFunding}) {
    const state=selected.get(trades)??{length:Math.min(5,trades.length),hours:24,byTime:false};
    selected.set(trades,state);
    state.period??=Math.max(1,Math.min(20,Math.floor(trades.length/4)));
    function render(){
      const count=state.period;
      const {recent,unused,history,metrics}=observe(trades,count);
      const size=history.length;
      const names={net:t('Net P&L','净盈亏'),depth:t('Max cash drawdown','最大回撤金额'),longest:t('Longest loss streak','最长连亏')};
      const value=(key,v)=>key==='net'?cash(v,signed):key==='depth'?signed(v).replace(/^\+/,''):num(v);
      const span=x=>full(trades[x.start].time)+' – '+full(trades[x.end-1].time)+' UTC';
      const flags=metrics.filter(m=>m.flag);
      const status=size<10?t('Limited history','历史区间较少'):
        flags.length?t('Review the latest block','近期表现值得复核'):t('No tail flag in this block','本段未触发尾部提示');
      root.innerHTML=`<section class="panel win-tools">
        <label>${t('Closes per block','每段平仓笔数')}<input required type="number" min="1" max="${trades.length}" step="1" value="${count}" id="watch-size"></label>
        <button id="watch-run" class="btn primary">${t('Compare','重新对照')}</button>
        <p>${t('Compare the latest block with earlier, equally sized non-overlapping blocks.','将最近一段单独留出，与更早的等长、不重叠区间比较。')}</p></section>
        <div class="win-grid"><section class="win-hero"><h2>${status}</h2>
        <p>${t('Net P&L by block · last block in gold','分段净盈亏 · 金色为最近一段')}</p>
        ${chart([...history,recent].map(w=>w.net),size,t('Profit by block','各段盈亏'))}
        <div class="win-key"><span>${num(size)} ${t('earlier blocks','个历史区间')}</span><b>${t('Latest','近期')} · ${num(count)} ${t('trades','笔')}</b></div>
        </section>${panel(t('Latest block','最近一段'),metrics.map(({key})=>[names[key],value(key,recent[key])]))}</div>
        <section class="panel win-detail"><h2>${t('How often was history as bad or worse?','过去有多少段一样差或更差？')}</h2>
         <p>${span(recent)}</p>
         <div class="scroll"><table><thead><tr>${[t('Metric','指标'),t('Latest','最近一段'),t('Earlier median','历史中位数'),t('Earlier worst','历史最差'),t('As bad or worse','一样差或更差')].map(s=>`<th>${s}</th>`).join('')}</tr></thead>
          <tbody>${metrics.map(({key,worse,median,extreme,flag})=>`<tr><td>${names[key]}</td><td>${value(key,recent[key])}</td>
          <td>${size?value(key,median):'—'}</td><td>${size?value(key,extreme):'—'}</td>
          <td class="${flag?'neg':''}">${size?num(worse)+' / '+num(size)+' · '+pct(worse/size):'—'}</td></tr>`).join('')}</tbody>
         </table></div>
        </section>
        <p class="win-note">${t('Skipped '+num(unused)+' unmatched closes at the beginning. Peaks and streaks reset each block. At least 10 earlier blocks are required to flag metrics with at most 10% as bad or worse.',
          '开头 '+num(unused)+' 笔不足一段，已排除。回撤峰值与连亏计数每段重新起算。至少有 10 个历史区间时，若一样差或更差的比例不超过 10%，对应项会标红。')}
        ${t('This is a descriptive check, not a probability of strategy failure. Check position size and fees before interpreting changes. No open losses. Long series are condensed.',
          '这是描述性提醒，不能据此判定策略失效。请核对仓位与费用变化。仅计算平仓结果，长序列图形经过压缩。')+advice(t,beforeFunding)}</p>`;
      const input=root.querySelector('#watch-size');
      function refresh(){if(input.reportValidity()){state.period=input.valueAsNumber;render();}}
      root.querySelector('#watch-run').onclick=refresh;
      input.onkeydown=e=>{if(e.key==='Enter')refresh();};
    }
    render();
  }

  globalThis.TradeWindows={scan,observe,outage,watch};
})();
