(() => {
  'use strict';

  const number=n=>n.toLocaleString('en-US');
  const cash=n=>n===null?'—':(n<0?'−':'')+'¥'+Math.abs(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  const stamp=(time,clock=false)=>new Date(time+8*3600000).toISOString().slice(0,clock?19:10).replace('T',' ');
  const pnl=n=>`<b class="${n>0?'pos':n<0?'neg':''}">${n>0?'+':''}${cash(n)}</b>`;
  const pageSize=10;
  let current=null;
  const reset=()=>{current=null;};

  function review(data) {
    const result=globalThis.StatementLedger.analyze(data.rows);
    return {...data,...result,byLine:new Map(data.rows.map(r=>[r.line,r]))};
  }

  function mount(root,{zh,t,icon,allowPreview,statementFile}) {
    const lang=zh?'zh':'en';
    const $=s=>root.querySelector(s);
    let pending=null, generation=0;
    const demo=()=>review(globalThis.StatementImport.parse(globalThis.StatementDemo,lang));
    const instructions=t('One ordinary CNY account. Include the header and complete history from a flat position for each security.','单个人民币普通账户，含表头。请从每只证券空仓时开始，导出连续完整的成交明细。');
    root.innerHTML=`<div class="heading">
      <div class="heading-main"><h1>${t('A-share statements','A 股交割单')}</h1>
        <span id="cn-source" class="pill"></span></div>
      <div class="controls"><button id="cn-reset" class="btn">${icon('refresh',15)}${t('Restore example','恢复样例')}</button>
        <button id="export" class="btn">${icon('download',15)}${t('Print view','打印当前视图')}</button></div></div>
      <section class="panel cn-intake">
        <div class="cn-intro"><h2>${t('Tonghuashun & broker exports','同花顺及券商成交明细')}</h2>
          <p>${instructions}</p>
          <a class="link" download href="examples/ashares.csv">${icon('download',14)}${t('Sample CSV','下载合成样例')}</a>
          <button class="link" id="cn-paste">${t('Paste from Excel','从 Excel 粘贴')}</button></div>
        <label id="cn-drop" class="drop">${icon('upload',21)}<b>${t('Choose or drop one statement','选择或拖入一份交割单')}</b>
          <small>CSV · TSV · TXT · XLSX · 10 MiB</small><input type="file" id="cn-file" accept=".txt,.tsv,.csv,.xls,.xlsx"></label>
        <div id="cn-copy" hidden><textarea id="cn-text" spellcheck="false" autocomplete="off" aria-label="${t('Statement rows','交割明细')}" placeholder="${t('Paste a table including column names','粘贴含表头的表格，读取后自动清空')}"></textarea>
          <button id="cn-read" class="btn">${t('Read table','读取表格')}</button></div>
        <div role="alert" id="cn-error" hidden></div>
        <div id="cn-check" hidden></div>
        <details><summary>${t('Export, fees and privacy','如何导出、费用口径与隐私')}</summary>
          <p>${t('In the PC trading client, look under Query → Delivery statement or Fills. Save ungrouped rows. Use a single Excel sheet without formulas or merged cells. For old XLS, copy the rows with the header.','在电脑交易客户端查询交割单或历史成交，保存未汇总的明细。Excel 请使用单张工作表，无公式、无合并单元格。旧版 XLS 可打开后连同表头复制。')}</p>
          <p>${t('Expected Chinese columns','常用列名')} · 成交日期、成交时间、证券代码、买卖标志、成交数量、成交金额 / 成交价格、成交编号。</p>
          <p>${t('Costs use the difference between signed cash and trade value, then total charges, then commission + stamp duty + transfer fee and other reported fees. Missing costs leave net results blank.','费用优先按发生金额与成交金额的差额计算，其次读取费用合计，最后按佣金、印花税、过户费和其他费相加。缺少必要费用时不显示净额。')}</p>
          <p>${t('This view uses Beijing time and CNY. Nothing is uploaded. Do not paste passwords. Refresh to clear. Printing includes the visible trades.','本页独立使用北京时间和人民币，文件不上传。请勿粘贴密码。刷新清空，打印会包含当前显示的交易。')}</p>
        </details>
      </section><div id="cn-report"></div>`;

    function status(text) {
      $('#cn-source').textContent=text;
      $('#cn-source').classList.toggle('local',!!current&&!pending);
    }

    function notes(data) {
      const other=data.rows.filter(r=>r.side==='other').length;
      const parts=[];
      if(data.duplicates)parts.push(number(data.duplicates)+t(' repeated fills removed by ID',' 行按成交编号去重'));
      if(data.missingIds)parts.push(number(data.missingIds)+t(' without fill ID, check for repeats',' 笔无成交编号，请核对重复行'));
      if(data.missingFees)parts.push(number(data.missingFees)+t(' without full costs, affected net values hidden',' 笔费用不全，相关净额留空'));
      if(other)parts.push(number(other)+t(' non-trade or unsupported rows',' 行非买卖或未支持的业务'));
      if(data.excluded.length)parts.push(number(data.excluded.length)+t(' securities excluded, see review tab',' 只证券已排除，见「待核对」'));
      return parts.length?`<p class="cn-note">${parts.join(' · ')}</p>`:'';
    }
    async function prepare(read) {
      const id=++generation;
      pending=null;
      $('#cn-error').hidden=true;
      $('#cn-check').hidden=true;
      $('#cn-report').replaceChildren();
      $('#export').disabled=true;
      status(t('Reading…','正在读取…'));
      try {
        const text=await read();
        if(id!==generation||!root.isConnected)return;
        if(new Blob([text]).size>10*1024*1024)throw new Error(t('Table exceeds 10 MiB.','表格超过 10 MiB。'));
        pending=review(globalThis.StatementImport.parse(text,lang));
        status(t('Confirm import','待确认'));
        const {rows,cycles,open}=pending;
        $('#cn-check').innerHTML=`<b>${stamp(rows[0].time)} – ${stamp(rows.at(-1).time)} · ${number(rows.length)} ${t('rows','条记录')} · ${number(cycles.length)} ${t('closed cycles','个完整回合')} · ${number(open.length)} ${t('still open','个未清仓')}</b>
          ${notes(pending)}
          <div class="cn-confirm"><label><input type="checkbox" id="cn-confirm">${t('One ordinary CNY account, with a complete ledger starting flat for the securities included.','我已核对同一人民币普通账户，计入盈亏的证券期初空仓、区间明细完整。')}</label>
          <button id="cn-run" class="btn primary" disabled>${t('Analyze statement','生成复盘')}</button></div>`;
        $('#cn-check').hidden=false;
        $('#cn-confirm').onchange=e=>$('#cn-run').disabled=!e.target.checked;
        $('#cn-run').onclick=()=>{
          if(!pending || !$('#cn-confirm').checked || !allowPreview(pending.rows))return;
          current=pending;
          pending=null;
          $('#cn-check').replaceChildren();
          $('#cn-check').hidden=true;
          display(current);
        };
      } catch(error) {
        if(id!==generation || !root.isConnected)return;
        status(t('Check file','待检查'));
        $('#cn-error').textContent=error.message;
        $('#cn-error').hidden=false;
      }
    }

    function choose(files) {
      if(!files.length)return;
      const selected=Array.from(files);
      $('#cn-text').value='';
      $('#cn-copy').hidden=true;
      prepare(()=>{
        if(selected.length!==1)throw new Error(t('Choose one file at a time.','请一次选择一个文件。'));
        return globalThis.StatementFile.read(selected[0],lang);
      });
    }
    $('#cn-file').onchange=e=>{choose(e.target.files);e.target.value='';};
    const drop=$('#cn-drop');
    drop.ondragover=e=>{e.preventDefault();drop.classList.add('over');};
    drop.ondragleave=()=>drop.classList.remove('over');
    drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');choose(e.dataTransfer.files);};
    $('#cn-paste').onclick=()=>{
      const copy=$('#cn-copy');
      copy.hidden=!copy.hidden;
      $('#cn-text').value='';
      if(!copy.hidden)$('#cn-text').focus();
    };
    $('#cn-read').onclick=()=>{
      const text=$('#cn-text').value;
      $('#cn-text').value='';
      $('#cn-copy').hidden=true;
      prepare(()=>text);
    };
    $('#cn-reset').onclick=()=>{reset();mount(root,{zh,t,icon,allowPreview});};

    function display(data) {
      status(current?t('Local file','本地数据'):t('Synthetic example','合成样例'));
      $('#export').disabled=false;
      const {stats,cycles,open,excluded}=data;
      const {net,fee,gross,wins}=stats;
      const count=cycles.length;
      const netKnown=net!==null;
      const result=netKnown?net:gross;
      const line=(label,value)=>`<div class="value-row"><span>${label}</span><b>${value}</b></div>`;
      const analysis=count?globalThis.TradeBreakpoint.analyze(netKnown?cycles:cycles.map(c=>({net:c.gross,fee:0}))):null;
      let finding=t('No fully closed cycles in this file. Inspect the open and excluded positions.','本表暂无完整清仓回合，请查看未清仓和待核对记录。');
      if(result>0) {
        const n=analysis.threshold;
        finding=t('Omit the best '+number(n)+' winning cycle(s) and P&L falls to ',
          '去掉最赚的 '+number(n)+' 个回合，盈亏降至 ')+cash(analysis.at(n).remaining)+t('.','。');
      }else if(count)finding=t('Closed cycles have no aggregate profit in this period.','此期间完整回合合计未盈利。');
      $('#cn-report').innerHTML=`<div class="cn-summary">
        <section class="cn-total">
          <span>${netKnown?t('Closed cycles · Net P&L','已清仓回合 · 净盈亏'):t('Closed cycles · Gross P&L','已清仓回合 · 毛盈亏')}</span>
          <strong>${pnl(result)}</strong>
          <p>${finding}</p></section>
        <section class="panel"><h2>${t('Settlement check','清仓对账')}</h2>
          ${line(t('Gross P&L','买卖差额'),cash(gross))}
          ${line(t('Fees and taxes','税费合计'),cash(fee))}
          ${line(t('Profitable / Closed','净盈利 / 清仓回合'),(wins===null?'—':number(wins))+' / '+number(count))}
        </section></div>
        ${notes(data)}
        <section class="panel table-panel">
          <div class="panel-title"><h2>${t('From first buy to final sale','从首次买入到清仓')}</h2><div class="segment" id="cn-tabs"></div></div>
          <div id="cn-list"></div>
        </section>
        <div id="cn-detail"></div>
        <p class="cn-foot">${t('A cycle starts flat and ends flat in the same security. Open cycles including partial sales, excluded securities and cash transfers do not contribute to the totals. This view omits account returns and unrealized P&L.','同一证券从空仓买入到全部卖出算一个回合。部分卖出但未清仓的回合、待核对证券和资金划转不计入汇总。这里不计算账户收益率或持仓浮盈亏。')}</p>`;
      const groups=[
        [t('Closed','已清仓'),cycles],[t('Open','未清仓'),open],[t('Review','待核对'),excluded]
      ];
      const explanations={
        short:t('Sale exceeds known shares. Include earlier purchases.','卖出超过可核对持仓，请补齐此前买入。'),
        corporate:t('Check a corporate action or unsupported activity.','请核对分红、转增或暂不支持的业务。'),
        ambiguous:t('Buy and sell order unclear. Export exact execution times.','同日买卖顺序不明，请补充精确成交时间。')
      };
      const table=(labels,body)=>`<div class="scroll"><table><thead><tr>${labels.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
      const cellRow=values=>`<tr>${values.map(v=>`<td>${v}</td>`).join('')}</tr>`;
      function page(target,rows,offset,makeTable) {
        const end=Math.min(offset+pageSize,rows.length);
        target.innerHTML=rows.length?makeTable(rows.slice(offset,end)):`<p class="cn-empty">${t('No rows here.','暂无记录。')}</p>`;
        if(rows.length<=pageSize)return;
        target.insertAdjacentHTML('beforeend',`<div class="pagination">
          <span>${number(offset+1)}–${number(end)} / ${number(rows.length)}</span>
          <button class="btn" data-delta="-1" ${offset?'':'disabled'}>${t('Previous','上一页')}</button>
          <button class="btn" data-delta="1" ${end===rows.length?'disabled':''}>${t('Next','下一页')}</button></div>`);
        for(const btn of target.querySelectorAll('[data-delta]'))btn.onclick=()=>page(target,rows,offset+Number(btn.dataset.delta)*pageSize,makeTable);
      }
      function detail(position) {
        const rows=position.lines?position.lines.map(i=>data.byLine.get(i)):data.rows.filter(r=>r.code===position.code);
        $('#cn-detail').innerHTML=`<section class="panel table-panel"><div class="panel-title">
          <h2>${position.code} · ${t('Source rows','原表明细')}</h2><button id="cn-hide" class="link">${t('Close','收起')}</button>
          </div><div id="cn-rows"></div></section>`;
        $('#cn-hide').onclick=()=>$('#cn-detail').replaceChildren();
        const sides={buy:t('Buy','买入'),sell:t('Sell','卖出'),other:t('Other','其他业务')};
        page($('#cn-rows'),rows,0,batch=>table([t('Source row','原表行'),t('Beijing time','北京时间'),t('Side','方向'),t('Shares','数量'),t('Mean price','折算均价'),t('Amount','成交金额'),t('Charges','税费')],
          batch.map(r=>{
            const amount=Number(r.amount)/100;
            return cellRow([r.line,stamp(r.time,r.hasTime),sides[r.side],r.qty?number(r.qty):'—',
              r.qty?'¥'+(amount/r.qty).toFixed(4):'—',r.qty?cash(amount):'—',r.fee===null?'—':cash(Number(r.fee)/100)]);
          }).join('')));
        $('#cn-detail').scrollIntoView({block:'nearest'});
      }
      function select(key) {
        const rows=groups[key][1];
        $('#cn-detail').replaceChildren();
        $('#cn-tabs').innerHTML=groups.map(([text,values],i)=>`<button aria-pressed="${key===i}" data-cn="${i}">${text} · ${number(values.length)}</button>`).join('');
        const labels=key===2?[t('Code','代码'),t('Source row','原表行'),t('Excluded from totals','整只证券未计入汇总')]:
          [t('Code','代码'),t('First buy','首次买入'),key?t('Last fill','末次成交'):t('Closed','清仓日期'),key?t('Remaining','剩余股数'):t('Bought','累计股数'),t('Buys','买入金额'),t('Sales','卖出金额'),t('Charges','税费'),t('Gross','毛盈亏'),t('Net','净盈亏')];
        page($('#cn-list'),rows,0,batch=>{
          $('#cn-detail').replaceChildren();
          return table(labels,batch.map(item=>{
            const id=item.line??item.lines[0];
            const code=`<button class="link" data-line="${id}">${item.code} ${icon('arrow',13)}</button>`;
            return cellRow(key===2?[code,item.line,explanations[item.reason]]:
              [code,stamp(item.entryTime),stamp(item.time),number(key?item.remaining:item.qty),cash(item.buy),cash(item.sell),cash(item.fee),pnl(item.gross),pnl(item.net)]);
          }).join(''));
        });
        $('#cn-list').onclick=e=>{
          const button=e.target.closest('[data-line]');
          if(button)detail(rows.find(v=>(v.line??v.lines[0])===Number(button.dataset.line)));
        };
      }
      $('#cn-tabs').onclick=e=>{
        const button=e.target.closest('[data-cn]');
        if(button)select(Number(button.dataset.cn));
      };
      select(count?0:open.length?1:2);
    }
    if(statementFile)choose([statementFile]);
    else display(current??demo());
  }
  globalThis.StatementUI={mount,reset};
})();
