(() => {
  'use strict';

  const aliases = {
    day:'成交日期 交易日期 成交日 发生日期 业务日期 交易日 日期 交割日期 清算日期',
    clock:'成交时间 交易时间 成交日期时间 交易日期时间 时间 发生时间 成交时刻',
    code:'证券代码 股票代码 证券代号 代码',
    side:'业务名称 买卖标志 买卖方向 买卖类别 操作 操作类型 交易方向 交易类别 业务类别 交易类型 买卖 方向 摘要 成交类型 买卖类型 业务类型',
    qty:'成交数量 交易数量 发生数量 成交股数 成交量 数量',
    price:'成交价格 成交价 交易价格 成交均价 价格',
    amount:'成交金额 交易金额 成交额',
    cash:'发生金额 资金发生额 资金发生金额 清算金额 交收金额 资金发生',
    fees:'费用合计 总费用 费用总额 税费合计 手续费合计',
    commission:'佣金 手续费 交易佣金 交易手续费',
    stamp:'印花税 印花税费', transfer:'过户费 过户费用', other:'其他费 其它费 其他费用 其它费用',
    id:'成交编号 成交序号 成交号码 成交号',
    account:'资金账号 资金帐号 资金账户 资金帐户 客户号',
    holder:'股东代码 股东账户 股东账号 证券账户 证券账号',
    currency:'币种 货币 币种名称'
  };
  const buys = new Set(['证券买入','股票买入','买入','买','普通买入','买入成交','买入证券','基金买入','买入股票','证券买入成交','B','BUY']);
  const sells = new Set(['证券卖出','股票卖出','卖出','卖','普通卖出','卖出成交','卖出证券','基金卖出','卖出股票','证券卖出成交','S','SELL']);
  const normal = v=>v.normalize('NFKC').replace(/\s+/g,'').replace(/\((元|人民币|股|份|元\/股|RMB)\)$/i,'');
  const clean = value=>value.replace(/^['’]/,'').trim();
  const abs = n=>n<0n?-n:n;
  const dayMs=86400000;

  // Convert an Excel 1900 serial or a local civil day without using the computer's timezone.
  function when(date,clock,fail) {
    const invalid = ()=>fail('Check the trade date and time.','请检查成交日期及时间。');
    let day=date, at=clock;
    const combined=/^(\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?|\d{8})[ T]+(.+)$/;
    const parts=combined.exec(clock) || combined.exec(date);
    if(parts) [day,at]=parts.slice(1);
    else if(!date) {day=clock;at='';}
    let stamp,ms;
    if(/^\d{5}(?:\.\d+)?$/.test(day)){
      const serial=Number(day);
      stamp=Date.UTC(1899,11,30)+Math.floor(serial)*dayMs;
      if (!at && !Number.isInteger(serial)) ms=Math.round((serial%1)*dayMs);
    } else {
      const m=/^(\d{4})(\d\d)(\d\d)$/.exec(day) || /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(day);
      if(!m)invalid();
      stamp=globalThis.TradeCSV.timestamp(m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0'));
    }
    if(!Number.isFinite(stamp) || stamp<Date.UTC(1990,0,1) || stamp>=Date.UTC(2100,0,1)) invalid();
    if(at) {
      if (/^(?:0|0?\.\d+)$/.test(at)) ms=Math.round(Number(at)*dayMs);
      else {
        const m=/^(\d{1,2}):(\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?$/.exec(at) ||
          /^(\d{1,2})(\d\d)(\d\d)$/.exec(at);
        if(!m || +m[1]>23 || +m[2]>59 || +m[3]>59) invalid();
        ms=((+m[1]*60 + +m[2])*60 + Number(m[3]||0))*1000 + Number((m[4]||'').padEnd(3,'0'));
      }
      if(ms>=dayMs)invalid();
    }
    // A date-only record could expose the whole day to a preview.
    return {time:stamp-8*3600000+(ms??dayMs-1),hasTime:ms!==undefined};
  }

  function amount(value,fail,qty=1) {
    const text=value.replace(/^[¥￥]/,'').replace(/^([+-]?)\./,(_,sign)=>sign+'0.');
    if(!/^[+-]?(?:\d{1,15}|\d{1,3}(?:,\d{3}){1,4})(?:\.\d{1,22})?$/.test(text))
      fail('Expected a decimal amount.','请检查成交金额、价格或税费，须为十进制数字。');
    const [whole,fraction='']=text.replace(/[,+-]/g,'').split('.');
    // XLSX may store long decimal expansions. Multiply before rounding once to fen.
    const units=BigInt(whole+fraction.padEnd(2,'0'))*BigInt(qty);
    const scale=10n**BigInt(Math.max(0,fraction.length-2));
    const cents=(units+scale/2n)/scale;
    if(cents>BigInt(Number.MAX_SAFE_INTEGER)) fail('Amount too large.','金额超出可计算范围。');
    return text.startsWith('-')?-cents:cents;
  }

  function fees(get,side,total,fail,ambiguousFees) {
    const invalid=()=>fail('Check signed cash changes and costs.','请检查发生金额正负号和费用是否一致，买入应扣款、卖出应收款。');
    const cost=key=>{
      const v=amount(get(key),fail);
      if(v<0n)invalid();
      return v;
    };
    const keys=['commission','stamp','transfer'];
    const known=keys.filter(key=>get(key)).reduce((sum,key)=>sum+cost(key),0n);
    // Never add component fees a second time to already settled cash flows.
    if(get('cash')){
      const cash=amount(get('cash'),fail);
      if(side==='buy'?cash>=0n:cash<=0n)invalid();
      const paid=side==='buy'?-cash-total:total-cash;
      if(paid<known || (get('fees') && paid!==cost('fees')))invalid();
      return paid;
    }
    if(get('fees')){
      const paid=cost('fees');
      if(paid<known)invalid();
      return paid;
    }
    if(ambiguousFees || !keys.every(key=>get(key)))return null;
    return known+(get('other')?cost('other'):0n);
  }

  function parse(source,lang='zh'){
    const t=(en,zh)=>lang==='zh'?zh:en;
    function error(line,en,zh){
      throw new Error((line?t('Line '+line+' · ','第 '+line+' 行 · '):'')+t(en,zh));
    }
    // Some spreadsheet exports wrap identifiers in a literal ="000001".
    const text=source.replace(/^\uFEFF/,'').replace(/(^|[,\t\n])="([0-9A-Za-z.:-]+)"(?=[,\t\r\n]|$)/g,'$1$2');
    const delimiter=text.trimStart().split(/\r?\n/,1)[0].includes('\t')?'\t':',';
    const csv=globalThis.TradeCSV.columnsOf(text,lang,delimiter);
    const header=csv.header.map(normal);
    const index={};
    for(const [key,labels] of Object.entries(aliases)) {
      for(const label of labels.split(' ')) {
        const i=header.indexOf(label);
        if(i===-1)continue;
        if(header.lastIndexOf(label)!==i)error(1,'Repeated column '+label,'重复列 '+label);
        index[key]=i;
        break;
      }
    }
    const need=[];
    if(index.day===undefined && index.clock===undefined)need.push('成交日期');
    if(index.code===undefined)need.push('证券代码');
    if(index.side===undefined)need.push('买卖标志');
    if(index.qty===undefined)need.push('成交数量');
    if(index.amount===undefined && index.price===undefined)need.push('成交金额 / 成交价格');
    if(need.length)error(1,'Missing columns · '+need.join(', '),'未找到所需列 · '+need.join('、'));
    // Several brokers break out regulatory charges that may already be inside commission.
    const ambiguousFees=header.some(v=>/^(经手费|规费|证管费|经管费|监管费|附加费|结算费)$/.test(v)) ||
      header.filter(v=>aliases.commission.split(' ').includes(v)).length>1;
    const rows=[],seen=new Map(),holders=new Map(),accounts=new Set();
    let duplicates=0,missingIds=0,missingFees=0;
    for(const {line,fields} of csv.rows) {
      if(!fields.some(Boolean))continue;
      const get=k=>clean(fields[index[k]]??'');
      const fail=(en,zh)=>error(line,en,zh);
      const label=normal(get('side')).toUpperCase();
      const side=buys.has(label)?'buy':sells.has(label)?'sell':'other';
      if(get('account'))accounts.add(get('account'));
      const rawCode=get('code').toUpperCase().replace(/^(SH|SZ|BJ)\.?/,'').replace(/\.(SH|SZ|BJ)$/,'');
      const code=/^\d{1,6}$/.test(rawCode)?rawCode.padStart(6,'0'):'';
      if(get('holder') && code && side!=='other'){
        if(holders.has(code)&&holders.get(code)!==get('holder'))fail('Multiple holder IDs for one symbol.','同一证券有多个股东账户，请分开导入。');
        holders.set(code,get('holder'));
      }
      if(accounts.size>1)fail('Use a single funding account.','请将多个资金账户分开导入。');
      if(get('currency') && !/^(?:人民币|人民币元|RMB|CNY|￥|¥)$/i.test(get('currency')))fail('CNY required.','仅支持人民币明细。');
      const instant=when(get('day'),get('clock'),fail);
      if(side==='other'){
        const ignored=/^(银证转账|银行转证券|证券转银行|银行转入|银行转出|资金转入|资金转出|利息归本|利息入账|结息)$/.test(label);
        if(!ignored && !code)fail('Unsupported activity without a symbol. Use cash equity fills.','无法识别业务或证券代码，请使用普通证券买卖明细。');
        rows.push({line,...instant,side,code,qty:0,amount:0n,fee:null,reason:ignored?'ignored':'corporate'});
        continue;
      }
      if(!code)fail('Invalid security code.','证券代码须为六位数字。');
      const q=get('qty').replace(/\.0+$/,'');
      if(!/^[+-]?(?:\d{1,12}|\d{1,3}(?:,\d{3}){1,3})$/.test(q) || (side==='buy'&&q.startsWith('-')))
        fail('Expected whole shares.','成交数量应为整数股，请核对买卖方向。');
      const qty=Math.abs(Number(q.replaceAll(',','')));
      const total=get('amount')?abs(amount(get('amount'),fail)):amount(get('price'),fail,qty);
      if(!qty || total<=0n)fail('Expected positive shares and trade value.','成交数量和成交金额须大于零。');
      const fee=fees(get,side,total,fail,ambiguousFees);
      if(get('id')){
        // Brokers may reuse execution numbers on another trading day. Order IDs can span fills.
        const day=Math.floor((instant.time+28800000)/dayMs);
        const key=[day,code,get('id')].join('|');
        const signature=JSON.stringify(fields);
        if(seen.has(key)){
          if(seen.get(key)!==signature)fail('Conflicting execution ID.','同日、同证券的成交编号冲突，请核对原表。');
          duplicates++;
          continue;
        }
        seen.set(key,signature);
      }else missingIds++;
      if(fee===null)missingFees++;
      rows.push({line,...instant,code,side,qty,amount:total,fee,reason:''});
    }
    if(!rows.some(r=>r.side!=='other'))error(0,'No cash equity buys or sells.','未识别普通证券买卖，请检查买卖标志或业务名称。');
    rows.sort((a,b)=>a.time-b.time);
    return {rows,duplicates,missingIds,missingFees};
  }
  globalThis.StatementImport={parse};
})();
