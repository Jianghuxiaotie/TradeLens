(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const { icon, TradeCSV, TradeCharts, TradeMetrics } = globalThis;
  const demo = TradeCSV.parse(globalThis.TradeDemo);
  const query = new URLSearchParams(location.search);
  let zh = query.has('lang') ? query.get('lang') === 'zh' : navigator.language.startsWith('zh');
  const t = (en, cn) => zh ? cn : en;
  const reports = globalThis.TradeReports.create(demo);
  const studies = {
    replay:['Decision replay','决策重演','replay'], outage:['Outage impact','停机压力','outage'],
    missed:['Missed signals','漏单核对','search'], watch:['Strategy watch','失效观察','stress'],
    rescue:['Drawdown offset','策略互救','rescue'], forward:['Forward test','前瞻盲验','lock']
  };
  const views = ['overview','lab','calendar','stress','compare','trades','ashares',...Object.keys(studies)];
  const independent = () => page==='forward' || page==='missed' || page==='ashares';
  let page = views.includes(query.get('view')) ? query.get('view') : 'overview';
  let source = reports.active.data, initial = reports.active.initial, days = 0, dd = false, group = 'symbol';
  const lab = globalThis.TradeLab;
  let drawPage;
  let search = '', side = '', offset = 0;
  let trades, stats, opening;
  const amount = new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  const decimal = v => v === null ? '—' : amount.format(v);
  const pct = v => decimal(v*100)+'%';
  const sign = v => v < -1e-9 ? '−' : v > 1e-9 ? '+' : '';
  const money = v => (v < -1e-9 ? '−' : '')+'$'+decimal(Math.abs(v));
  const signed = v => sign(v)+'$'+decimal(Math.abs(v));
  const tone = v => v < -1e-9 ? 'neg' : v > 1e-9 ? 'pos' : '';
  const date = time => new Date(time).toISOString().slice(0,10);
  const full = time => new Date(time).toISOString().slice(0,16).replace('T',' ');
  const day = 86400000;
  const sideName = value => value === 'Long' ? t('Long','做多') : t('Short','做空');
  const netLabel = () => source.fundingMissing ? t('P&L before funding','资金费前盈亏') : t('Net P&L','净盈亏');
  const cost = (v, funding=false) => source.netOnly || (funding && source.fundingMissing) ? '—' : signed(v);
  function shortDate(time, year=false) {
    const d = new Date(time);
    return d.toLocaleDateString(t('en-US','zh-CN'), {
      timeZone:'UTC', month:'short', day:'numeric', year:year ? 'numeric' : undefined
    });
  }
  const escapeHTML = value => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const dot = color => `<i class="dot" style="background:${color}"></i>`;
  const info = label => `<button type="button" class="info" aria-label="${label}" data-tip="${label}">${icon('info',15)}</button>`;
  const options = (values, value) => values.map(([k,label]) => `<option value="${k}" ${value===k?'selected':''}>${label}</option>`).join('');
  const select = (id, values, value, label) => `<label class="select"><select aria-label="${label}" id="${id}">${options(values,value)}</select>${icon('down',14)}</label>`;
  function header() {
    const pages = [['overview',t('Overview','总览')],['lab',t('Breakpoint','盈利临界点')],['calendar',t('Calendar','日历')],
      ['stress',t('Stress test','压力测试')],['compare',t('Compare','对比')],['trades',t('Trades','明细')]];
    const upload = t('Import CSV','导入 CSV');
    $('header').querySelector('nav').innerHTML = pages.map(([id,label]) =>
      `<button data-page="${id}" ${page===id?'aria-current="page"':''}>${icon(id,17)}${label}</button>`).join('') +
      `<button class="research" data-page="replay" ${studies[page]?'aria-current="page"':''}>${icon('research',17)}${t('Research','研究室')}</button>`;
    $('header').querySelector('.actions').innerHTML = `
        <button id="language" aria-label="${t('切换到中文','Switch to English')}">${icon('language')}${t('中文','EN')}</button>
        <a class="github" href="https://github.com/Jianghuxiaotie/TradeLens" target="_blank" rel="noreferrer" aria-label="GitHub">${icon('github',21)}</a>
        ${independent()?'':`<button class="btn primary" id="import">${icon('upload',17)}${upload}</button>`}
      `;
    $('footer').innerHTML = `<span>${icon('lock',14)}${t('CSV analysis runs locally in your browser','CSV 仅在本地浏览器中分析')}</span>
      <span>TradeLens <b>·</b> ${page==='ashares'?t('Beijing time · CNY','北京时间 · 人民币'):t('UTC · Amounts in USD equivalents','UTC · 金额按美元等值显示')}</span>`;
  }
  function researchBar() {
    if (!studies[page]) return '';
    const items=Object.entries(studies).map(([id,[en,cn,name]])=>
      `<button data-page="${id}" ${page===id?'aria-current="page"':''}>${icon(name,16)}${t(en,cn)}</button>`);
    return `<div class="study-tabs" role="group" aria-label="${t('Research','研究室')}">${items.join('')}</div>`;
  }
  function title() {
    const study=studies[page];
    if (independent()) {
      return `<div class="heading"><h1>${t(...study)}</h1>${page==='missed'?
        `<button class="btn" id="export">${icon('download',16)}${t('Export PDF','导出 PDF')}</button>`:''}</div>`;
    }
    const multi=page==='compare'||page==='rescue';
    const first = trades[0].time, last = trades.at(-1).time;
    const label = shortDate(first, date(first).slice(0,4) !== date(last).slice(0,4) || zh) + ' – ' + shortDate(last, true);
    const range = t('Date range','日期范围');
    const titles = {overview:t('Strategy fragility','策略脆弱性分析'),lab:t('Profit breakpoint','盈利临界点'),trades:t('Trade history','交易明细'),
      calendar:t('Trading calendar','盈亏日历'),stress:t('Stress test','压力测试'),compare:t('Compare reports','账户与策略对比')};
    const {active} = reports;
    const list = reports.list();
    const picker = multi || (active.demo && active.id===0) ? '' :
      select('report-id',list.map(r=>[r.id,escapeHTML(r.account+' · '+r.strategy)]),active.id,t('Active report','当前报告'));
    return `<div class="heading"><div class="heading-main"><h1>${study?t(...study):titles[page]}</h1>
      ${active.demo ? `<span class="pill">${dot('#7458ec')}${t('Demo data','模拟数据')}</span>` :
        `<button class="pill local" id="reset">${icon('refresh',13)}${t('Clear & reset','清空并恢复演示')}</button>`}${picker}</div>
      <div class="controls">
        ${multi?'':`<label class="btn range">${icon('date',16)}${label}${icon('down',15)}
          <select id="range" aria-label="${range}">${options([[0,t('All dates','全部日期')],[180,t('Last 180 days','最近 180 天')],[90,t('Last 90 days','最近 90 天')],[30,t('Last 30 days','最近 30 天')],[7,t('Last 7 days','最近 7 天')]],days)}</select>
        </label>`}
        <button class="btn" id="export">${icon('download',16)}${t('Export PDF','导出 PDF')}</button>
      </div></div>${multi?'':importSummary(source)}`;
  }

  function importSummary(data) {
    if (!data.exchange) return '';
    const title = data.format === 'fills' ? t('Trade history','成交历史') : t('Closed positions','已平仓记录');
    const details = data.notes.map(pair => escapeHTML(t(...pair)));
    return `<aside class="import-info">${icon('info',17)}<div><b>${data.exchange} · ${title}</b>
      ${details.join(' ')}</div></aside>`;
  }

  function metrics() {
    const s = stats;
    let wins = 0, up = 0, down = 0;
    const ratios = [], rates = [];
    trades.forEach(({net},i) => {
      if (net > 0) { wins++; up += net; }
      if (net < 0) down -= net;
      if (i >= Math.min(9,Math.floor(trades.length*.12))) {
        rates.push(wins/(i+1));
        if (down) ratios.push(up/down);
      }
    });
    const ret = opening > 0 ? `<span class="change ${tone(s.net)}">${sign(s.net)}${pct(Math.abs(s.net)/opening)}</span> ${t('return','回报率')}` : '—';
    const items = [
      ['wallet',netLabel(),signed(s.net),ret,s.curve.map(p=>p.balance),source.netOnly ? t('Reported net P&L.','使用交易所提供的净盈亏。') :
        source.fundingMissing ? t('Gross P&L minus trading fees.','毛盈亏减交易手续费。') : t('Gross P&L minus fees plus signed funding.','毛盈亏减手续费，加上带正负号的资金费。')],
      ['target',t('Win rate','胜率'),pct(s.winRate),t(s.wins+' of '+trades.length+' trades',trades.length+' 笔中盈利 '+s.wins+' 笔'),rates,t('Profitable trades divided by all closed trades.','盈利笔数除以全部已平仓交易笔数。')],
      ['bars',t('Profit factor','盈利因子'),decimal(s.profitFactor),t('Payoff ratio ','盈亏比 ')+decimal(s.payoff),ratios,t('Total wins divided by absolute losses after costs. Payoff uses averages.','扣费后总盈利除以总亏损绝对值。盈亏比按平均盈亏计算。')],
      ['loss',t('Max drawdown','最大回撤'),pct(s.maxDrawdown),t('Realized balance','按平仓余额计算'),s.curve.map(p=>-p.drawdown),t('Largest decline from a realized peak. Open losses are excluded.','从平仓余额峰值算起的最大跌幅，不含持仓浮亏。')]
    ];
    return `<div class="metrics">${items.map(([name,title,value,desc,data,help],i)=>`<section class="panel metric m${i}">
      <div class="metric-label"><span class="tile">${icon(name,17)}</span>${title}${info(help)}</div>
      <div class="metric-bottom"><div><strong class="${value.length>12?'long':''}">${value}</strong><small>${desc}</small></div>
      ${TradeCharts.spark(data,i)}</div></section>`).join('')}</div>`;
  }

  function distribution() {
    let groups;
    if (group === 'symbol') {
      groups = stats.bySymbol.slice(0,4);
      if (stats.bySymbol.length>4) groups.push({symbol:t('Other','其他'),count:stats.bySymbol.slice(4).reduce((a,b)=>a+b.count,0)});
    } else if (group === 'side') {
      const longs = trades.filter(t=>t.side==='Long').length;
      groups = [{symbol:sideName('Long'),count:longs},{symbol:sideName('Short'),count:trades.length-longs}];
    } else {
      groups = [{symbol:t('Wins','盈利'),count:stats.wins},{symbol:t('Losses','亏损'),count:stats.losses},
        {symbol:t('Flat','持平'),count:trades.length-stats.wins-stats.losses}];
    }
    return TradeCharts.ring(groups.filter(g=>g.count),trades.length,t('Total trades','交易笔数'),v=>(v*100).toFixed(1)+'%');
  }

  const valueRow = (label,amount,style='',extra='') => `<div class="value-row ${extra}"><span>${label}</span><b class="${style}">${amount}</b></div>`;
  function overview() {
    const fragility = globalThis.TradeFragility;
    // Changing language or chart type keeps the same ledger and simulations.
    lastRange.analysis ??= fragility.analyze(trades,opening,lab.baseline(trades));
    const summary = fragility.render(lastRange.analysis,{
      t,icon,pct,cash:v=>lab.cash(v,signed),observed:stats.maxDrawdown,beforeFunding:source.fundingMissing
    });
    return `${summary}${metrics()}<div class="grid">
      <section class="panel history">
        <div class="panel-title"><h2>${t('Performance curve','业绩曲线')}</h2><div class="segment">
        <button data-graph="balance" aria-pressed="${!dd}">${t('Balance','余额')}</button><button data-graph="dd" aria-pressed="${dd}">${t('Drawdown','回撤')}</button></div></div>
        <div class="legend">${dd ? `<span>${dot('#ef5774')}${t('Peak-to-trough drawdown','相对峰值回撤')}</span>` :
          `<span>${dot('#664bf5')}${t('Realized balance','平仓余额')}</span><span><i class="dash"></i>${t('Starting balance','期初余额')} <b>${money(opening)}</b></span>`}</div>
        <div id="curve" class="plot"></div>
      </section>
      <section class="panel mix">
        <div class="panel-title"><h2>${t('Trade distribution','交易分布')}</h2>
        ${select('group',[['symbol',t('Symbol','交易对')],['side',t('Side','方向')],['result',t('Outcome','结果')]],group,t('Group trades by','分组方式'))}</div>
        <div id="distribution">${distribution()}</div>
      </section>
      <section class="panel monthly"><div class="panel-title"><h2>${t('Monthly P&L','月度盈亏')}</h2>
        <div class="legend"><span>${dot('#16b78b')}${t('Profit','盈利')}</span><span>${dot('#ef5774')}${t('Loss','亏损')}</span></div></div>
        <div id="monthly" class="plot"></div>
      </section>
      <section class="panel breakdown"><div class="panel-title"><h2>${t('P&L breakdown','盈亏构成')}</h2>
        ${info(t('Positive funding is received. A dash means the breakdown is unavailable.','收到资金费为正。横线表示文件缺少相关明细。'))}</div>
        ${valueRow(dot('#664bf5')+t('Gross P&L','毛盈亏'),cost(stats.gross))}
        ${valueRow(dot('#ffb355')+t('Trading fees','手续费'),cost(-stats.fee))}
        ${valueRow(dot('#5795fa')+t('Funding','资金费'),cost(stats.funding,true))}
        ${valueRow(netLabel(),signed(stats.net),tone(stats.net),'total')}
      </section></div>
      <section class="panel table-panel"><div class="panel-title"><h2>${t('Recent trades','最近交易')}</h2>
        <button data-page="trades" class="link">${t('View all','全部交易')} ${icon('right',16)}</button></div>${table(trades.slice(-5).reverse())}</section>`;
  }

  function table(rows) {
    const fields = [t('Closed at (UTC)','平仓时间 (UTC)'),t('Symbol','交易对'),t('Side','方向'),t('Gross P&L','毛盈亏'),t('Fees','手续费'),t('Funding','资金费'),netLabel()];
    return `<div class="scroll"><table><thead><tr>${fields.map(f=>`<th>${f}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(r=>`<tr><td>${full(r.time)}</td><td><b>${r.symbol}</b></td><td><span class="tag ${r.side}">${sideName(r.side)}</span></td>
      <td>${cost(r.gross)}</td><td>${cost(-r.fee)}</td><td>${cost(r.funding,true)}</td><td class="${tone(r.net)}"><b>${signed(r.net)}</b></td></tr>`).join('')}</tbody></table></div>`;
  }
  function history() {
    return `<section class="panel table-panel"><div class="panel-title">
      <label class="query">${icon('search',17)}<input id="search" type="search" maxlength="48" placeholder="${t('Search symbol','搜索交易对')}" value="${escapeHTML(search)}"></label>
      ${select('side',[['',t('Both sides','全部方向')],['Long',sideName('Long')],['Short',sideName('Short')]],side,t('Position side','持仓方向'))}
    </div><div id="results"></div></section>`;
  }
  function results() {
    const all = trades.filter(r => r.symbol.includes(search.trim().toUpperCase()) && (!side || side === r.side)).reverse();
    const count = all.length;
    const sum = all.reduce((a,b)=>a+b.net,0);
    $('results').innerHTML = count ? `<div class="summary">${count} ${t('trades','笔交易')} · ${netLabel()} <b class="${tone(sum)}">${signed(sum)}</b></div>
      ${table(all.slice(offset, offset+15))}
      <div class="pagination"><span>${offset+1} – ${Math.min(count, offset+15)} / ${count}</span>
      <button id="prev" class="btn" ${!offset?'disabled':''}>${t('Previous','上一页')}</button>
      <button id="next" class="btn" ${offset+15>=count?'disabled':''}>${t('Next','下一页')}</button></div>` :
      `<p class="empty">${t('No matching trades. Try a different symbol or side.','找不到匹配的交易，请更换交易对或方向。')}</p>`;
  }
  function stress() {
    return `<div id="risk"></div><div class="grid stress">
      <section class="panel">
        <h2>${t('Without the top 5 winners','剔除盈利最高的 5 笔')}</h2>
        <div class="big ${tone(stats.withoutTop5)}">${signed(stats.withoutTop5)}</div>
        ${valueRow(netLabel(),signed(stats.net))}
        ${valueRow(t('Profit removed','剔除的盈利'),money(stats.net-stats.withoutTop5))}
        <p>${t('Remove up to five profitable trades and keep every other outcome unchanged. No new trades are simulated.','最多剔除五笔盈利交易，其余交易保持不变，不模拟替代交易。')}</p>
      </section>
      <section class="panel"><h2>${t('What if fees doubled?','手续费翻倍会怎样？')}</h2>
        ${source.netOnly ? `<p>${t('Unavailable without separate trading fees.','该文件未提供完整的手续费明细，无法进行此项测试。')}</p>` :
          valueRow(netLabel(),signed(stats.net)) +
          valueRow(t('Additional fees','增加的手续费'),signed(-stats.fee)) +
          valueRow(t('Adjusted P&L','调整后盈亏'),signed(stats.net-stats.fee),tone(stats.net-stats.fee),'total')}
      </section>
      <section class="panel"><h2>${t('Realized outcomes','平仓结果')}</h2>
        ${valueRow(t('Starting balance','期初余额'),money(opening))}
        ${valueRow(t('Average net P&L per trade','每笔平均净盈亏'),signed(stats.expectancy))}
        ${valueRow(t('Longest losing streak','最长连亏'),stats.longestLossStreak+t(' trades',' 笔'))}
      </section>
    </div>`;
  }

  function importDialog() {
    const formats = [
      ['Binance',t('USDⓈ-M Trade History','U 本位合约成交历史')],
      ['OKX',t('Position history','仓位历史')],
      ['Bybit',t('Closed Positions','已平仓仓位')],
    ];
    $('modal').innerHTML = `<div class="panel-title"><h2 id="modalTitle">${t('Import CSV','导入 CSV')}</h2>
      <button id="close" aria-label="${t('Close','关闭')}">${icon('close',21)}</button></div>
      <p>${icon('lock',15)} ${t('Local only. Preview reveals P&L.','文件留在本地。普通预览会显示盈亏。')}
        <button class="link" id="blind-link">${t('Use blind import','改用前瞻盲验')} ${icon('arrow',14)}</button></p>
      <button class="cn-link" id="ashares-link">${icon('file',18)}<span><b>${t('A-share statements','A 股交割单')}</b>
        <small>${t('Tonghuashun & broker exports · CSV, Excel or paste','同花顺等券商明细 · CSV、Excel 或粘贴')}</small></span>${icon('arrow',17)}</button>
      <div class="report-fields">
        <label class="field">${t('Account label','账户别名')}<input id="account-label" autocomplete="off" maxlength="32" placeholder="${t('Optional','选填')}"></label>
        <label class="field">${t('Strategy label','策略别名')}<input id="strategy-label" autocomplete="off" maxlength="32" placeholder="${t('Optional','选填')}"></label>
      </div>
      <label class="field">${t('Starting balance (USD or USDT)','期初余额（USD 或 USDT）')}
        <input type="number" id="initial" value="${initial}" min="0.00000001" max="1000000000000" step="any" required>
      </label>
      <label class="drop" id="drop">${icon('upload',26)}<b id="filename">${t('Drop a CSV or click to choose','拖入 CSV 或点击选择文件')}</b>
        <small>UTF-8 · CSV · 10 MiB</small><input id="file" type="file" accept=".csv,text/csv,.xlsx,.xls,.txt,.tsv" multiple></label>
      <p class="pair-note">${t('For Binance funding, select Trade History and Transaction History together.',
        '如需计入币安资金费，请同时选择成交历史和资金流水两个文件。')}</p>
      <div id="error" role="alert"></div>
      <div id="preview" role="status"></div>
      <details open id="samples">
        <summary>${t('Supported CSVs · download samples','支持的 CSV 格式 · 下载样例')}</summary>
        <div class="formats">${formats.map(([name,type])=>`<a download href="examples/${name.toLowerCase()}.csv">
          <b>${name}</b><span>${type}</span>${icon('download',15)}</a>`).join('')}</div>
        <div class="examples"><a download href="examples/binance-funding.csv">${icon('file',16)}${t('Binance funding','币安资金流水')}</a>
          <a download href="examples/demo.csv">${icon('file',16)}${t('Generic trades','通用平仓记录')}</a>
          <a download href="examples/fills.csv">${icon('file',16)}${t('Generic fills','通用逐笔成交')}</a></div>
        <p>${t('USDT perpetuals only. Use English headers. OKX also supports Simplified Chinese.',
         '交易所文件仅支持 USDT 永续合约，请使用英文表头。欧易也支持简体中文表头。')}</p>
      </details>
      <button id="analyze" class="primary btn" disabled>${t('Analyze trades','分析交易')}${icon('right',17)}</button>`;
    const box = $('modal'), drop = $('drop'), file = $('file'), balance = $('initial'), error = $('error');
    box.classList.remove('card-modal');
    const preview = $('preview'), analyze = $('analyze');
    let selected, request = 0;
    function showView(view,statementFile) {
      box.close();
      page=view;
      render(statementFile);
      window.scrollTo(0,0);
    }
    const choose = async items => {
      const current = ++request;
      const files = Array.from(items);
      selected = null;
      analyze.disabled = true;
      error.textContent = '';
      preview.textContent = '';
      $('filename').textContent = files.slice(0,2).map(f=>f.name).join(' + ') || t('Choose a CSV','选择 CSV');
      if (files.length===1 && /\.(xlsx?|txt|tsv)$/i.test(files[0].name))return showView('ashares',files[0]);
      if (!files.length || files.length>2 || files.some(item=> !/\.csv$/i.test(item.name) || item.size > 10*1024*1024)) {
        error.textContent = t('Choose one CSV or a Binance pair, up to 10 MiB each.','请选择一份 CSV 或两份配套的币安 CSV，每份不超过 10 MiB。');
        return;
      }
      try {
        const raw = await Promise.all(files.map(item => item.arrayBuffer()));
        if (!box.open || !analyze.isConnected || request !== current) return;
        if (files.length===1 && globalThis.StatementFile.looksLikeStatement(raw[0])) return showView('ashares',files[0]);
        const [input,extra] = raw.map(bytes => new TextDecoder('utf-8',{fatal:true}).decode(bytes));
        const data = TradeCSV.parse(input,t('en','zh'),extra,{timing:true});
        if (!allowPreview(data.trades)) return;
        const net = data.trades.reduce((sum,trade)=>sum+trade.net,0);
        const generic = t('Generic CSV · Missing fee and funding columns count as zero.','通用 CSV · 缺少手续费或资金费列时按零计算。');
        preview.innerHTML = (importSummary(data) || `<p>${generic}</p>`) +
          valueRow(t(data.trades.length+' closed trades',data.trades.length+' 笔已平仓交易'),signed(net),tone(net)) +
          (data.duplicates ? `<small>${t('Duplicates skipped','已跳过的重复记录')} · ${data.duplicates}</small>` : '');
        $('samples').open = false;
        selected = data;
        analyze.disabled = false;
      } catch (err) {
        if (request !== current) return;
        $('samples').open = true;
        error.textContent = err instanceof TypeError ? t('Check that the CSV uses UTF-8.','请检查 CSV 是否使用 UTF-8 编码。') : err.message;
      }
    };
    file.onchange = () => choose(file.files);
    drop.ondragover = e => {e.preventDefault(); drop.classList.add('over');};
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); choose(e.dataTransfer.files); };
    $('close').onclick = () => box.close();
    $('blind-link').onclick=()=>showView('forward');
    $('ashares-link').onclick=()=>showView('ashares');
    box.onclose = () => { if (!box.open) box.replaceChildren(); };
    analyze.onclick = () => {
      if (!selected || !balance.reportValidity()) return;
      reports.add(selected,Number(balance.value),$('account-label').value,$('strategy-label').value);
      box.close();
      load();
      notify(t(selected.trades.length+' closed trades · '+selected.duplicates+' duplicates skipped',
        selected.trades.length+' 笔已平仓交易 · 跳过 '+selected.duplicates+' 条重复记录'));
    };
    box.showModal();
  }

  let timeout;
  function notify(message) {
    clearTimeout(timeout);
    $('notice').textContent = message;
    $('notice').hidden = false;
    timeout = setTimeout(() => $('notice').hidden = true,3800);
  }
  function load() {
    source = reports.active.data;
    initial = reports.active.initial;
    days = offset = 0;
    search = side = '';
    if (page === 'trades') page = 'overview';
    lab.reset();
    group = 'symbol';
    dd = false;
    render();
    window.scrollTo(0,0);
  }
  const hide = () => $('tooltip').hidden = true;
  function tooltip(event, content) {
    const tip = $('tooltip');
    tip.hidden = false;
    tip.textContent = content;
    tip.style.left = Math.max(4, Math.min(innerWidth-tip.offsetWidth-6, event.clientX+14))+'px';
    tip.style.top = Math.max(4,event.clientY-tip.offsetHeight-15)+'px';
  }
  function axis(v,span) {
    if (Math.abs(v) < span * 1e-10) return '0';
    const places = Math.max(0,Math.min(6,2-Math.floor(Math.log10(span))));
    return v.toLocaleString('en-US',{maximumFractionDigits:places,notation:Math.abs(v)>=1e6?'compact':'standard'});
  }
  function draw(event) {
    if (drawPage) return drawPage();
    if (page !== 'overview') return;
    const fmt = {
      tooltip, hide, signed, print: event?.type === 'beforeprint',
      axisMoney: (v,span) => '$'+axis(v,span),
      axisPct: (v,span) => axis(v*100,span*100)+'%',
      tick: (time,span) => span < day ? full(time).slice(11) : span > 365*day ? date(time).slice(0,7) : shortDate(time),
      monthlyTitle: n => n === 1 ? t('Monthly P&L','月度盈亏') : t('P&L per '+n+' active months', '每 '+n+' 个交易月盈亏'),
      month: (from,to,count) => {
        const time = new Date(from+'-01T00:00:00Z');
        if (count>12) return from.slice(2).replace('-','/');
        return time.toLocaleDateString(t('en-US','zh-CN'),{timeZone:'UTC',month:'short'});
      },
      point: (point,index) => (index ? full(point.time)+' UTC' : t('Starting balance','期初余额'))+'\n'+money(point.balance)+
        ' · '+t('Drawdown ','回撤 ')+pct(point.drawdown)
    };
    TradeCharts.history($('curve'),stats.curve,opening,dd,fmt);
    TradeCharts.monthly($('monthly'),trades,fmt);
  }
  let lastRange;
  function calculate() {
    if (lastRange?.source === source && lastRange.days === days && lastRange.initial === initial) return;
    const end = source.trades.at(-1).time;
    const cutoff = days ? (Math.floor(end/day)+1-days) * day : -Infinity;
    let start = source.trades.findIndex(trade=>trade.time >= cutoff);
    opening = initial;
    for (let i=0;i<start;i++) opening += source.trades[i].net;
    if (opening <= 0 && days) {
      start = days = 0;
      opening = initial;
      notify(t('Nonpositive starting balance in this range. Showing all dates.','该区间期初余额不为正，已显示全部日期。'));
    }
    trades = source.trades.slice(start);
    stats = TradeMetrics.summarize(trades,opening);
    lastRange = {source, days, initial};
  }
  function allowPreview(rows) {
    const forward=globalThis.TradeForward;
    if (forward.needsWarning(rows) && !window.confirm(t(
      'This preview could reveal results in your open forward test. Continue and mark possible exposure?',
      '预览可能提前揭晓前瞻验证期的盈亏。确认继续并标记为可能已查看？'))) return false;
    forward.noteViewed(rows);
    return true;
  }
  function render(statementFile) {
    hide();
    document.documentElement.lang = t('en','zh-CN');
    document.title = t('TradeLens · Strategy fragility','TradeLens · 策略脆弱性分析');
    header();
    const formatters = {t,zh,icon,signed,full};
    if (independent()) {
      drawPage=null;
      $('notice').hidden=true;
      const module={forward:globalThis.TradeForward,missed:globalThis.TradeMissed,ashares:globalThis.StatementUI}[page];
      if(page==='ashares') document.title=t('TradeLens · A-share statements','TradeLens · A 股交割单');
      $('report').innerHTML=(page==='ashares'?'':researchBar()+title())+`<div id="${page}"></div>`;
      module.mount($(page),{...formatters,allowPreview,statementFile});
      return;
    }
    calculate();
    $('report').innerHTML = researchBar()+title() + (page==='overview' ? overview() : page==='trades' ? history() :
      page==='stress' ? stress() : `<div id="${page}"></div>`);
    const report = {...formatters,trades,opening,demo:reports.active.demo,beforeFunding:source.fundingMissing,netOnly:source.netOnly};
    drawPage = page === 'lab' ? lab.mount($('lab'),{...report,demo:reports.active.demo,sideName,modal:$('modal')}) : null;
    if (page==='calendar') globalThis.TradeCalendar.mount($('calendar'),report);
    if (page==='replay') globalThis.TradeReplay.mount($('replay'),report);
    if (page==='outage') globalThis.TradeWindows.outage($('outage'),report);
    if (page==='watch') globalThis.TradeWindows.watch($('watch'),report);
    if (page==='rescue') globalThis.TradeRescue.mount($('rescue'),{
      ...formatters,datasets:reports.list(),activeId:reports.active.id,onAdd:importDialog
    });
    if (page==='compare') globalThis.TradeCompare.mount($('compare'),{
      ...formatters,datasets:reports.list(),activeId:reports.active.id,onAdd:importDialog,
      onActivate(id) { reports.activate(id); page='overview'; load(); },
      onRemove(id) { reports.remove(id); load(); }
    });
    if (page==='stress') drawPage=globalThis.TradeRisk.mount($('risk'),{
      ...report,opening,preview:lastRange.analysis?.simulation
    });
    if (page === 'trades') results();
    draw();
  }

  document.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.page) {
      page = button.dataset.page;
      // Only overview shortcuts select a preset. Normal navigation keeps edits.
      if (button.dataset.scenario) {
        if (page==='lab') lab.reset();
        if (page==='stress') globalThis.TradeRisk.reset(Number(button.dataset.scenario));
      }
      offset = 0;
      render();
      window.scrollTo(0,0);
    } else if (button.dataset.graph) {
      dd = button.dataset.graph === 'dd';
      render();
    } else if (button.id==='language') {
      zh = !zh;
      render();
    } else if (button.id==='import') importDialog();
    else if (button.id==='reset') {
      reports.restore();
      globalThis.TradeRisk.reset();
      globalThis.TradeMissed.reset();
      globalThis.StatementUI.reset();
      load();
    }
    else if (button.id==='export') { hide(); window.print(); }
    else if (button.id==='prev' || button.id==='next') {
      offset += button.id==='prev' ? -15 : 15;
      results();
      window.scrollTo(0,0);
    }
  });
  document.addEventListener('change', ({target}) => {
    switch(target.id) {
      case 'range': days = Number(target.value); offset = 0; lab.reset(); render(); break;
      case 'group': group = target.value; $('distribution').innerHTML=distribution(); break;
      case 'side': side = target.value; offset = 0; results(); break;
      case 'report-id': reports.activate(Number(target.value)); load(); break;
    }
  });
  document.addEventListener('input', ({target}) => {
    if (target.id==='search') { search = target.value; offset = 0; results(); }
  });
  document.addEventListener('pointermove', e => {
    const hint = e.target.closest('[data-tip]');
    if (hint) tooltip(e,hint.dataset.tip);
    else if (!e.target.closest('#curve')) hide();
  });
  document.addEventListener('focusin', ({target}) => {
    if (target.dataset.tip) {
      const box = target.getBoundingClientRect();
      tooltip({clientX:box.x,clientY:box.y},target.dataset.tip);
    }
  });
  document.addEventListener('focusout',hide);
  document.addEventListener('pointerout',e=>{ if (!e.relatedTarget) hide(); });
  window.addEventListener('scroll',hide);
  window.addEventListener('resize',draw);
  window.addEventListener('beforeprint',draw);
  window.addEventListener('afterprint',draw);
  render();
  document.fonts.ready.then(draw);
})();
