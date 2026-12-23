(() => {
  'use strict';

  const day = 86400000;
  const selectedDays = new WeakMap();
  const iso = time => new Date(time).toISOString().slice(0,10);

  // Binary rounding near zero can make a flat day look like a win or loss.
  function total(rows, field='net') {
    let balance = 0n, places = 0;
    for (const row of rows) {
      const net = row[field];
      const [text, exponent = 0] = String(net).split('e');
      const precision = (text.split('.')[1]?.length ?? 0) - Number(exponent);
      if (precision > places) {
        balance *= 10n ** BigInt(precision - places);
        places = precision;
      }
      balance += BigInt(text.replace('.', '')) * 10n ** BigInt(places - precision);
    }
    return Number(balance + 'e-' + places);
  }

  function groupDays(trades) {
    const days = new Map();
    for (const trade of trades) {
      const key = iso(trade.time);
      if (!days.has(key)) days.set(key, []);
      days.get(key).push(trade);
    }
    return days;
  }

  // Weeks start on Monday. A leap year starting on Sunday spans 54 columns.
  function yearGrid(year, days) {
    const start = new Date(0);
    start.setUTCFullYear(year);
    const first = +start;
    const offset = (start.getUTCDay()+6)%7;
    const count = (start.setUTCFullYear(year+1)-first)/day;
    return Array.from({ length:count }, (_,i)=>{
      const time = first+i*day;
      const key = iso(time);
      const rows = days.get(key) ?? [];
      return {time, key, month:Number(key.slice(5,7)), number:Number(key.slice(8)),
        weekday:(offset+i)%7, week:Math.floor((offset+i)/7), rows, net:total(rows)};
    });
  }

  function summary(cells) {
    const active = cells.filter(cell=>cell.rows.length);
    let best, worst, wins = 0, losses = 0, count = 0;
    for (const cell of active) {
      if (!best || cell.net>best.net) best=cell;
      if (!worst || cell.net<worst.net) worst=cell;
      if (cell.net>0) wins++;
      if (cell.net<0) losses++;
      count += cell.rows.length;
    }
    return { net:total(active), active:active.length, count, wins, losses, flat:active.length-wins-losses, best, worst };
  }

  function shade(cell,peak) {
    if (!cell.rows.length) return 'idle';
    if (cell.net===0) return 'flat';
    return (cell.net>0?'win':'loss') + Math.max(1,Math.ceil(4*Math.abs(cell.net)/peak));
  }

  function mount(root, {trades,t,zh,icon,full,signed,beforeFunding,netOnly}) {
    const days = groupDays(trades);
    if (!days.size) {
      root.textContent = t('No closed trades in this period.','该时段没有平仓记录。');
      return;
    }
    const years = [...new Set([...days.keys()].map(key=>Number(key.slice(0,4))))].sort((a,b)=>a-b);
    const months = Array.from({length:12},(_,i)=>i+1);
    const names = t(['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],['一','二','三','四','五','六','日']);
    const monthName = (m,short=false) => zh ? m+'月' : new Date(Date.UTC(2000,m-1)).toLocaleString('en-US',
      {month:short?'short':'long',timeZone:'UTC'});
    const format = value => {
      if (!value || Math.abs(value)>=.01) return signed(value);
      return (value>0?'+':'−')+'$'+Math.abs(value).toLocaleString('en-US',{ maximumSignificantDigits:3 });
    };
    const shortMoney = value => {
      const size = Math.abs(value);
      if (!value) return '0';
      if (size<.01) return value>0?'+&lt;0.01':'−&lt;0.01';
      const label = size>=1e9 ? size.toExponential(1) :
        size.toLocaleString('en-US',{maximumSignificantDigits:3,notation:'compact'});
      return (value>0?'+':'−')+label;
    };
    const quantity = n => t(n+(n===1?' trade':' trades'),n+' 笔');
    const tone = n => n>0?'pos':n<0?'neg':'';
    const money = net => `<b class="${tone(net)}">${format(net)}</b>`;
    const none = t('No closes','无平仓');
    const describe = cell => cell.key+' · '+(cell.rows.length?format(cell.net)+' · '+quantity(cell.rows.length):none);
    const select = (name,label,options,current,display) =>
      `<label class="select"><select aria-label="${label}" class="cal-${name}">${options.map(x=>
        `<option value="${x}" ${x===current?'selected':''}>${display(x)}</option>`).join('')}</select>${icon('down',14)}</label>`;
    const find = selector=>root.querySelector(selector);
    const pageSize = 5;
    let page = 0;
    let selected = selectedDays.get(trades) ?? iso(trades.at(-1).time);
    let grid, year, peak;

    root.classList.add('trade-calendar');
    root.innerHTML = `<section class="panel cal-annual"></section>
      <div class="cal-lower"><section class="panel cal-month-panel"></section>
      <section class="panel cal-inspector" aria-live="polite"></section></div>`;

    function renderYear(y) {
      year = y;
      grid = yearGrid(y,days);
      const stats = summary(grid);
      peak = Math.max(Math.abs(stats.best.net),Math.abs(stats.worst.net));
      const width = grid.at(-1).week+1;
      const heading = t('Annual P&L heatmap','年度盈亏热力图')+(beforeFunding?t(' · before funding','（未计资金费）'):'');
      const monthAxis = grid.filter(c=>c.number===1).map(c=>
        `<span class="cal-axis-month" style="grid-column:${c.week+2}/span 3;grid-row:1">${monthName(c.month,true)}</span>`).join('');
      const weekAxis = names.map((name,index)=>index%2 ? '' :
        `<span class="cal-axis-day" style="grid-column:1;grid-row:${index+2}">${name}</span>`).join('');
      const steps = prefix => [1,2,3,4].map(n=>`<i class="${prefix+n}"></i>`).join('');
      find('.cal-annual').innerHTML = `<div class="panel-title">
          <div class="cal-heading"><h2>${heading}</h2>${money(stats.net)}</div>
          ${select('year',t('Year','年份'),years,year,v=>v)}
        </div>
        <div class="cal-counts">
          <span>${t(stats.active+' active days',stats.active+' 个平仓日')}</span>
          <span class="pos">${t(stats.wins+' positive',stats.wins+' 天盈利')}</span>
          <span class="neg">${t(stats.losses+' negative',stats.losses+' 天亏损')}</span>
          <span>${t(stats.flat+' flat',stats.flat+' 天持平')}</span>
        </div>
        <div class="cal-scroll"><div class="cal-map" style="--weeks:${width}" role="group"
          aria-label="${t('Annual P&L heatmap. Use arrow keys to navigate.','年度盈亏热力图，可用方向键选择日期。')}">
          ${monthAxis}${weekAxis}
          ${grid.map(c=>`<button class="cal-pixel ${shade(c,peak)}" data-day="${c.key}" data-tip="${describe(c)}"
            style="grid-column:${c.week+2};grid-row:${c.weekday+2}" aria-label="${describe(c)}" tabindex="-1"></button>`).join('')}
        </div></div>
        <div class="cal-key">
          <small>${t('UTC closes in the selected range · darker cells indicate larger moves',
            '按所选时段的 UTC 平仓日统计 · 颜色越深，盈亏绝对值越大')}</small>
          <div class="cal-palette">
            <span><i class="idle"></i>${none}</span><span><i class="flat"></i>${t('Flat','持平')}</span>
            <span>${t('Loss','亏损')}${steps('loss')}</span><span>${t('Profit','盈利')}${steps('win')}</span>
          </div>
        </div>`;
    }
    function renderMonth(m) {
      const cells = grid.filter(c=>c.month===m);
      const stats = summary(cells);
      const arrow = (direction,text,disabled) => `<button class="btn" data-step="${direction}" aria-label="${text}"
        ${disabled?'disabled':''}>${icon('right',16)}</button>`;
      find('.cal-month-panel').innerHTML = `<div class="panel-title">
          <div class="cal-heading"><h2>${t('Monthly P&L','月度盈亏')}</h2>${stats.count?money(stats.net):'—'}</div>
          <div class="cal-chooser">
            ${arrow(-1,t('Previous month','上月'),m===1&&year===years[0])}
            ${select('month',t('Month','月份'),months,m,v=>monthName(v))}
            ${arrow(1,t('Next month','下月'),m===12&&year===years.at(-1))}
          </div>
        </div>
        <div class="cal-grid" role="group" aria-label="${monthName(m)}">
          ${names.map(w=>`<span>${w}</span>`).join('')}
          ${cells.map(c=>`<button data-day="${c.key}" class="cal-date ${shade(c,peak)}" data-tip="${describe(c)}"
            style="grid-column:${c.weekday+1}" aria-label="${describe(c)}" aria-pressed="${c.key===selected}">
            <span>${c.number}</span>
            <b>${c.rows.length?shortMoney(c.net):'—'}</b>
            <small>${c.rows.length?quantity(c.rows.length):''}</small>
          </button>`).join('')}
        </div>
        <div class="cal-month-footer">
          <small>${quantity(stats.count)} · ${t(stats.active+' active days',stats.active+' 个平仓日')}</small>
          ${stats.count?`<button class="link" data-jump="${stats.best.key}">${t('Best day','最高日盈亏')} ${money(stats.best.net)}</button>
          <button class="link" data-jump="${stats.worst.key}">${t('Worst day','最低日盈亏')} ${money(stats.worst.net)}</button>`:''}
        </div>`;
    }

    function renderTrades(cell) {
      const { rows,net } = cell;
      const count = rows.length;
      const first = page*pageSize;
      const last = Math.min(first+pageSize,count);
      const wins = rows.filter(row=>row.net>0).length;
      const title = new Date(cell.time).toLocaleDateString(t('en-US','zh-CN'),
        {year:'numeric',month:'short',day:'numeric',timeZone:'UTC'});
      const heading = t('Closed trades','平仓明细');
      const costRow = (label,value)=>`<div><span>${label}</span><b>${value}</b></div>`;
      const costs = !netOnly && rows.every(row=>[row.gross,row.fee,row.funding].every(Number.isFinite))
        ? `<div class="cal-costs">
            ${costRow(t('Gross P&L','毛盈亏'),format(total(rows,'gross')))}
            ${costRow(t('Fees','手续费'),format(-total(rows,'fee')))}
            ${costRow(t('Funding','资金费'),beforeFunding?'—':format(total(rows,'funding')))}
          </div>` : '';
      const table = `<div class="cal-list" role="list" aria-label="${heading}">
        ${rows.slice(first,last).map(row=>`<div class="cal-row" role="listitem">
          <div><b>${row.symbol}</b><small>${full(row.time).slice(11)} UTC · ${row.side==='Long'?t('Long','做多'):t('Short','做空')}</small></div>
          ${money(row.net)}</div>`).join('')}</div>`;
      find('.cal-inspector').innerHTML = `<div class="panel-title">
          <h2>${title}</h2><span class="pill">${quantity(count)}</span>
        </div>
        <div class="cal-daily">${count?money(net):'—'}</div>
        ${count ? `<div class="cal-rate">
          <small>${t('Win rate','胜率')}</small>
          <span>${(wins*100/count).toFixed(1)}%</span></div>
          <div class="cal-bar"><div style="width:${wins*100/count}%"></div></div>
          ${costs}<h3>${heading}</h3>${table}` :
          `<p>${t('No trades closed on this date in the selected range.','所选范围内，这一天没有平仓记录。')}</p>`}
        ${count>pageSize?`<div class="pagination"><span>${first+1} – ${last} / ${count}</span>
          <button class="btn" data-offset="-1" ${!page?'disabled':''}>${t('Previous','上一页')}</button>
          <button class="btn" data-offset="1" ${last===count?'disabled':''}>${t('Next','下一页')}</button>
        </div>`:''}`;
    }

    function pick(key) {
      const nextYear = Number(key.slice(0,4));
      const differentMonth = year!==nextYear || selected.slice(0,7)!==key.slice(0,7);
      if (year!==nextYear) renderYear(nextYear);
      selected = key;
      selectedDays.set(trades,key);
      page = 0;
      const cell = grid.find(c=>c.key===key);
      if (differentMonth) renderMonth(cell.month);
      for (const node of root.querySelectorAll('[data-day][aria-pressed="true"],[data-day="'+key+'"]')) {
        const active = node.dataset.day===key;
        node.setAttribute('aria-pressed',String(active));
        if (node.classList.contains('cal-pixel')) node.tabIndex=active?0:-1;
      }
      const pixel = find('.cal-pixel[aria-pressed="true"]');
      const strip = find('.cal-scroll');
      const left = pixel.getBoundingClientRect().left-strip.getBoundingClientRect().left;
      if (left<36 || left+pixel.offsetWidth>strip.clientWidth-5) {
        strip.scrollLeft += left-strip.clientWidth/2;
      }
      renderTrades(cell);
    }

    function openMonth(y,m) {
      const prefix = String(y).padStart(4,'0')+'-'+(m?String(m).padStart(2,'0')+'-':'');
      const latest = [...days.keys()].findLast(key=>key.startsWith(prefix));
      pick(latest ?? prefix+'01');
    }

    root.onchange = ({target}) => {
      if (target.matches('.cal-year')) openMonth(Number(target.value));
      if (target.matches('.cal-month')) openMonth(year, Number(target.value));
      find('.'+target.classList[0])?.focus({preventScroll:true});
    };
    root.onclick = event => {
      const button = event.target.closest('button');
      if (!button) return;
      const { day:key, jump, step, offset } = button.dataset;
      if (key || jump) pick(key || jump);
      if (step) {
        const m = Number(selected.slice(5,7))+Number(step);
        if (m<1 || m>12) openMonth(years[years.indexOf(year)+Number(step)],m<1?12:1);
        else openMonth(year,m);
        find('[data-step="'+step+'"]').focus({preventScroll:true});
      }
      if (offset) {
        page+=Number(offset);
        renderTrades(grid.find(c=>c.key===selected));
        find('[data-offset="'+offset+'"]').focus({preventScroll:true});
      }
    };
    root.onkeydown = event => {
      if (!event.target.matches('.cal-pixel')) return;
      const delta = {ArrowUp:-1,ArrowDown:1,ArrowLeft:-7,ArrowRight:7}[event.key];
      if (!delta) return;
      event.preventDefault();
      const next = grid[grid.findIndex(c=>c.key===selected)+delta];
      if (next) {
        pick(next.key);
        find('.cal-pixel[aria-pressed="true"]').focus({preventScroll:true});
      }
    };
    pick(selected);
  }

  globalThis.TradeCalendar = { groupDays, yearGrid, summary, shade, mount };
})();
