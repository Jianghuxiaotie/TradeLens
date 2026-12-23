(() => {
  'use strict';

  const DAY = 86400000;
  const day = time => Math.floor(time / DAY);
  const date = d => new Date(d * DAY).toISOString().slice(0, 10);
  const colors = ['#664bf5', '#059877', '#e88222', '#367fe6', '#db416e', '#168a9e', '#a643c6', '#7c8a26'];

  // Use whole UTC dates so different closing hours still compare on the same day.
  function overlap(datasets) {
    if (!datasets.length || datasets.some(d => !d.trades.length)) return null;
    const start = Math.max(...datasets.map(d => day(d.trades[0].time)));
    const end = Math.min(...datasets.map(d => day(d.trades.at(-1).time)));
    return start <= end ? { start, end } : null;
  }

  function compare(dataset, period, summarize) {
    const { trades, initial } = dataset;
    const start = period?.start ?? day(trades[0].time);
    const end = period?.end ?? day(trades.at(-1).time);
    let before = 0, first = 0;
    while (first < trades.length && day(trades[first].time) < start) before += trades[first++].net;
    const opening = initial + before;
    let last = first;
    while (last < trades.length && day(trades[last].time) <= end) last++;
    const count = last - first;
    const row = { ...dataset, start, end, opening, count, net: null, change: null, drawdown: null, win: null, points: [] };
    if (!count || opening <= 0) return row;

    const stats = summarize(trades.slice(first, last), opening);
    // Only the plot uses end-of-day balances. Keep intraday closes for drawdown.
    const points = [{ day: start - 1, value: 0 }];
    for (const { time, balance } of stats.curve) {
      const d = day(time);
      if (points.at(-1).day === d) points.pop();
      points.push({ day: d, value: (balance - opening) / opening });
    }
    if (points.at(-1).day < end) points.push({ day: end, value: points.at(-1).value });
    return { ...row, net: stats.net, change: stats.net / opening, drawdown: stats.maxDrawdown,
      win: stats.winRate, points };
  }

  function sortRows(rows, key, ascending) {
    return [...rows].sort((a, b) => {
      if (a[key] === null || b[key] === null) return Number(a[key] === null) - Number(b[key] === null);
      const delta = typeof a[key] === 'string' ? a[key].localeCompare(b[key]) : a[key] - b[key];
      return ascending ? delta : -delta;
    });
  }

  function valueAt(row, d) {
    if (!row.points.length || d < row.start || d > row.end) return null;
    let lo = 0, hi = row.points.length;
    while (hi - lo > 1) {
      const mid = Math.floor((hi + lo) / 2);
      if (row.points[mid].day <= d) lo = mid;
      else hi = mid;
    }
    return row.points[lo].value;
  }

  const html = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const pct = (v, signed = false) => v === null ? '—' :
    (signed && v > 0 ? '+' : '') + (100*v).toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2}) + '%';
  const tone = n => n > 0 ? 'pos' : n < 0 ? 'neg' : '';

  function plot(target, rows, t) {
    const series = rows.filter(row => row.points.length);
    if (!series.length) {
      target.innerHTML = `<p class="cmp-note">` + t('No comparable closes.', '当前区间无可比交易。') + '</p>';
      return;
    }
    const left = Math.min(...series.map(r => r.start)) - 1;
    const right = Math.max(...series.map(r => r.end));
    let low = 0, high = 0;
    for (const {points} of series) for (const {value} of points) {
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    const rough = (high - low || .01) / 5;
    const power = 10 ** Math.floor(Math.log10(rough));
    const step = ([1,1.5,2,2.5,3,4,5,6,8,10].find(n => n*power >= rough) ?? 10) * power;
    const bottom = Math.floor(low / step), top = Math.max(bottom + 1, Math.ceil(high / step));
    const x = d => +(1000*(d-left)/(right-left)).toFixed(2);
    const y = v => +(280*(top-v/step)/(top-bottom)).toFixed(2);
    let grid = '';
    for (let n=bottom; n<=top; n++) {
      const percent = Number((n*step*100).toPrecision(4));
      grid += `<div class="cmp-tick ${n===0?'cmp-zero':''}" style="top:${y(n*step)/2.8}%"><span>${percent}%</span></div>`;
    }
    const tickCount = Math.min(4, right-left-1);
    for (let i=0; i<=tickCount; i++) {
      const d = left+1+Math.round((right-left-1)*i/(tickCount||1));
      const pos = i===0 && tickCount ? 0 : x(d)/10;
      grid += `<span class="cmp-date ${!i&&tickCount?'cmp-first':i===tickCount?'cmp-last':''}" style="left:${pos}%">
        ${date(d)}</span>`;
    }
    const paths = series.map(({points,color}) => {
      const start = points[0];
      const coords = points.slice(1).map(p => `H${x(p.day)}V${y(p.value)}`).join('');
      return `<path vector-effect="non-scaling-stroke" d="M${x(start.day)} ${y(0)}${coords}" stroke="${color}" stroke-width="2.3" stroke-linejoin="round" fill="none"/>`;
    });
    target.innerHTML = `<div class="cmp-chart" role="slider" aria-label="${t('Inspect UTC day','查看 UTC 日期')}"
        tabindex="0" aria-valuemin="${left+1}" aria-valuemax="${right}" aria-valuenow="${right}" aria-valuetext="${date(right)}">
        ${grid}<svg width="100%" height="100%" viewBox="0 0 1000 280" preserveAspectRatio="none" aria-hidden="true">${paths.join('')}</svg>
        <div class="cmp-cursor" hidden><strong></strong></div></div>`;
    const chart = target.querySelector('.cmp-chart');
    const cursor = target.querySelector('.cmp-cursor');
    const values = target.parentElement.querySelectorAll('.cmp-value');
    let current = right;
    function inspect(d) {
      current = Math.min(right, Math.max(left+1,d));
      const pos = x(current)/10;
      cursor.hidden = false;
      cursor.style.left = pos + '%';
      cursor.firstChild.textContent = date(current);
      cursor.firstChild.style.transform = pos>70 ? 'translateX(-100%)' : pos<30 ? '' : 'translateX(-50%)';
      chart.setAttribute('aria-valuenow',current);
      chart.setAttribute('aria-valuetext',date(current));
      rows.forEach((row,i) => values[i].textContent = pct(valueAt(row,current),true));
    }
    function reset() {
      cursor.hidden = true;
      rows.forEach((row,i) => values[i].textContent = pct(row.change,true));
    }
    chart.onpointermove = chart.onpointerdown = e => {
      const rect = chart.getBoundingClientRect();
      inspect(Math.round(left + (e.clientX-rect.left)*(right-left)/rect.width));
    };
    chart.onpointerleave = chart.onblur = reset;
    chart.onfocus = () => inspect(current);
    chart.onkeydown = e => {
      const keys = {ArrowLeft:current-1, ArrowRight:current+1, Home:left+1, End:right};
      if (Object.hasOwn(keys,e.key)) {
        e.preventDefault();
        inspect(keys[e.key]);
      }
    };
  }
  function mount(root, context) {
    const { datasets, activeId, onAdd, onRemove, onActivate, t, icon, signed } = context;
    const source = datasets.map((d,i) => ({...d, index:i, color:colors[i%colors.length]}));
    const fields = [
      ['account', t('Account','账户')], ['strategy',t('Strategy','策略')], ['opening',t('Opening','期初余额')],
      ['change',t('Return','收益率')], ['drawdown',t('Max drawdown','最大回撤')],
      ['count',t('Trades','交易笔数')], ['win',t('Win rate','胜率')], ['net',t('P&L','盈亏')],
    ];
    const filters = { account:null, strategy:null };
    let common = false, sortKey = 'change', ascending = false, rows;
    const container = document.createElement('div');
    container.className = 'cmp';
    root.replaceChildren(container);
    const find = selector => container.querySelector(selector);
    const swatch = color => `<i style="background:${color}"></i>`;
    const costLabel = row => row.beforeFunding ? t('Before funding','未计资金费') :
      row.netOnly ? t('Net only','仅净盈亏') : t('As recorded','按文件记录');

    function filtersMenu(key, label) {
      const names = [...new Set(source.map(item => item[key]))];
      return `<label class="select"><select aria-label="${label}" data-filter="${key}">
        <option value="">${label}</option>
        ${names.map(name => `<option value="${html(name)}" ${name===filters[key]?'selected':''}>${html(name)}</option>`).join('')}
        </select>${icon('down',14)}</label>`;
    }

    function table() {
      const ordered = sortRows(rows,sortKey,ascending);
      const headers = fields.map(([name,label]) => {
        const sorted = name===sortKey;
        const direction = ascending?'ascending':'descending';
        return `<th scope="col" aria-sort="${sorted?direction:'none'}">
          <button data-order="${name}">${label}<span>${sorted?(ascending?'↑':'↓'):'↕'}</span></button></th>`;
      });
      const content = ordered.map(row => {
        const period = date(row.start)+(row.start===row.end?'':' – '+date(row.end));
        const selected = row.id===activeId;
        return `<tr>
          <td><b>${swatch(row.color)}<bdi>${html(row.account)}</bdi></b>
            <small>${period}</small></td>
          <td><bdi>${html(row.strategy)}</bdi><small>${costLabel(row)}</small></td>
          <td>${signed(row.opening).replace(/^\+/,'')}</td>
          <td class="${tone(row.change)}"><b>${pct(row.change,true)}</b></td>
          <td>${pct(row.drawdown)}</td><td>${row.count}</td><td>${pct(row.win)}</td>
          <td class="${tone(row.net)}">${row.net===null?'—':signed(row.net)}</td>
          <td><button class="link" data-open="${row.index}">${t('Open','查看')}${icon('arrow',14)}</button>
            <button class="cmp-remove" data-remove="${row.index}" aria-label="${t('Remove','移除')} ${html(row.account)} / ${html(row.strategy)}"
            ${source.length<2?'disabled':''}>${icon('close',15)}</button>
            ${selected?`<small>${t('Active report','当前报告')}</small>`:''}
          </td>
        </tr>`;
      });
      find('.cmp-results').innerHTML = `<table><thead><tr>${headers.join('')}<th scope="col">${t('Report','报告')}</th></tr></thead><tbody>${content.join('')}</tbody></table>`;
    }

    function render() {
      const selected = source.filter(d => (!filters.account || d.account===filters.account) &&
        (!filters.strategy || d.strategy===filters.strategy));
      const period = overlap(selected);
      const shared = selected.length > 1 && !!period && common;
      rows = selected.map(d => compare(d, shared?period:null, globalThis.TradeMetrics.summarize));
      const legend = rows.map(row => `<div>${swatch(row.color)}<bdi>${html(row.account)} · ${html(row.strategy)}</bdi>
        <b class="cmp-value">${pct(row.change,true)}</b></div>`).join('');
      const notes = [];
      if (selected.length===1) {
        notes.push(source.length===1
          ? t('Import a second CSV to compare accounts or strategies.','再导入一份 CSV 即可对比不同账户或策略。')
          : t('Clear the filters to include more reports.','清除筛选条件可加入其他报告。'));
      } else if (shared) {
        notes.push(t('Each series starts from its own balance just before the first shared UTC day.',
          '各条曲线均以共同区间首日 UTC 零点之前的余额为起点。'));
      } else if (!period) {
        notes.push(t('These reports have no overlapping UTC dates. Results span different periods.',
          '各份报告的 UTC 日期没有交集，比较时请注意区间不同。'));
      } else if (rows.some(r=>r.start!==period.start || r.end!==period.end)) {
        notes.push(t('Dates differ. Select common dates to align the periods.','各报告起止日期不同，可切换至共同日期对齐区间。'));
      }
      if (rows.some(r=>!r.points.length)) {
        notes.push(t('Dashes indicate no closes or a nonpositive opening balance.',
          '没有平仓记录或期初余额不为正时，相关指标显示为横线。'));
      }
      if (rows.some(r=>r.beforeFunding || r.netOnly)) {
        notes.push(t('Review the cost labels. Some reports omit funding or lack a fee breakdown.',
          '部分报告未计资金费或缺少费用明细，请核对各行的费用口径。'));
      }
      const coverage = shared ? date(period.start)+' – '+date(period.end) : t('Each report starts at 0%','各报告均从 0% 起算');
      container.innerHTML = `<section class="panel cmp-view">
        <div class="cmp-controls"><div>
          ${filtersMenu('account',t('All accounts','全部账户'))}
          ${filtersMenu('strategy',t('All strategies','全部策略'))}
          ${filters.account || filters.strategy ? `<button class="link" data-clear>${t('Clear','清除筛选')}</button>` : ''}
        </div>
        <button class="btn" data-add>${icon('upload',16)}${t('Add report','添加报告')}</button></div>
        ${rows.length ? `<div class="panel-title"><h2>${t('Cumulative return','累计收益率')}</h2>
          <div class="segment">
          <button data-period="all" aria-pressed="${!shared}">${t('Full history','全部日期')}</button>
          <button data-period="common" aria-pressed="${shared}" ${!period || rows.length<2?'disabled':''}>${t('Common dates','共同日期')}</button>
          </div></div>
          <small>${coverage} · ${t('Daily close, UTC','UTC 日末余额')}</small>
          <div class="cmp-series">${legend}</div>
          <div class="cmp-plot"></div>
          ${notes.length ? `<p class="cmp-note">${notes.join(' ')}</p>` : ''}` :
          `<p class="cmp-note">${t('No matching reports. Clear the filters or add a CSV.','没有匹配的报告，请清除筛选条件或导入 CSV。')}</p>`}
        </section>
        ${rows.length ? `<section class="panel table-panel">
          <div class="panel-title"><h2>${t('Performance by report','各报告交易表现')}</h2>
            <small>${t('Drawdown uses every closed trade','回撤按每笔平仓后的余额计算')}</small></div>
          <div class="scroll cmp-results"></div></section>` : ''}`;
      if (rows.length) {
        plot(find('.cmp-plot'),rows,t);
        table();
      }
    }

    container.onchange = ({target}) => {
      const key = target.dataset.filter;
      if (key) {
        filters[key] = target.value || null;
        render();
        find('[data-filter="'+key+'"]').focus({preventScroll:true});
      }
    };
    container.onclick = event => {
      const btn = event.target.closest('button');
      if (!btn || btn.disabled) return;
      const {add, clear, open, remove, period, order} = btn.dataset;
      if (add!==undefined) return onAdd();
      if (open!==undefined) return onActivate(source[open].id);
      if (remove!==undefined) return onRemove(source[remove].id);
      if (order) {
        ascending = order===sortKey ? !ascending : ['account','strategy','drawdown'].includes(order);
        sortKey = order;
        table();
        find('[data-order="'+order+'"]').focus({preventScroll:true});
      } else if (clear!==undefined || period) {
        if (clear!==undefined) filters.account=filters.strategy=null;
        if (period) common = period==='common';
        render();
        find(period?'[data-period="'+period+'"]':'[data-filter="account"]').focus({preventScroll:true});
      }
    };
    render();
  }

  globalThis.TradeCompare = { mount, overlap, compare, sortRows, valueAt };
})();
