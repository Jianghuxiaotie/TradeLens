(() => {
  'use strict';

  function key(name) {
    const normalized = name.toLowerCase().replace(/[\s_()（）-]/g, '');
    return normalized === 'timeutc' ? 'dateutc' : normalized;
  }

  function utcTime(value, line, fail) {
    const time = value.replace('T', ' ').replace(/Z$/i, '');
    if (!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d{1,3})?$/.test(time)) {
      fail(line, 'Expected UTC time with seconds.', '请使用精确到秒的 UTC 时间。');
    }
    return time;
  }

  const incomeColumns = ['time', 'type', 'amount', 'asset', 'symbol', 'transactionid'];
  const incomeKey = name => key(name) === 'dateutc' ? 'time' : key(name);

  function isIncome(headers) {
    const labels = headers.map(incomeKey);
    return incomeColumns.every(name => labels.includes(name));
  }

  function funding(headers, rows, fail) {
    const labels = headers.map(incomeKey);
    if (!isIncome(headers) || new Set(labels).size !== labels.length) {
      fail(1, 'Missing or duplicate Binance Transaction History column.',
        '币安资金流水缺少必填列或列名重复。');
    }
    // Commissions and realized profit already come from Trade History.
    const payments = [];
    for (const { fields, line } of rows) {
      const get = name => fields[labels.indexOf(name)] ?? '';
      if (!/^funding[ _]fee$/i.test(get('type'))) continue;
      const symbol = get('symbol').toUpperCase();
      if (!/^[A-Z0-9]+USDT$/.test(symbol) || get('asset').toUpperCase() !== 'USDT') {
        fail(line, 'Funding needs a USDT perpetual symbol and USDT asset.',
          '资金费必须注明 USDT 永续合约名称，结算币种须为 USDT。');
      }
      const id = get('transactionid');
      if (!id) fail(line, 'Missing funding Transaction ID.', '缺少资金费流水编号。');
      const time = utcTime(get('time'), line, fail);
      payments.push({ line, time, symbol, id, funding: get('amount') });
    }
    if (!payments.length) {
      fail(1, 'No funding fee rows in Binance Transaction History.', '币安资金流水中未找到资金费记录。');
    }
    return payments;
  }

  function matches(headers) {
    const labels = headers.map(key);
    // Claim spot layouts as well, so an unsupported file cannot fall through
    // to the generic linear fills parser and lose its fee currency.
    return labels.includes('dateutc') && (labels.includes('symbol') || labels.includes('pair')) &&
      ['realizedprofit', 'feecoin', 'executed'].some(name => labels.includes(name));
  }

  function normalize(headers, rows, fail) {
    const labels = headers.map(key).map(name => name === 'pair' ? 'symbol' : name);
    const has = name => labels.includes(name);
    if (new Set(labels).size !== labels.length) {
      fail(1, 'Duplicate Binance column.', '币安列名重复。');
    }
    if (!['side', 'price', 'quantity', 'fee', 'realizedprofit'].every(has) || has('executed')) {
      fail(1, 'Use Binance USDⓈ-M Futures Trade History, not a spot or order export.',
        '请导入币安 U 本位合约成交历史，现货和委托历史不适用。');
    }
    if (has('funding') || has('fundingfee')) {
      fail(1, 'Use the generic fills template to include funding.', '如需计入资金费，请使用通用逐笔成交模板。');
    }

    const directions = new Map();
    const fills = rows.map(({ fields, line }) => {
      const get = name => fields[labels.indexOf(name)] ?? '';
      const symbol = get('symbol').toUpperCase();
      if (!/^[A-Z0-9]+USDT$/.test(symbol) || (has('quoteasset') && get('quoteasset').toUpperCase() !== 'USDT')) {
        fail(line, 'Only Binance USDT perpetuals are supported.', '仅支持币安 USDT 永续合约。');
      }
      if (has('positionside') && get('positionside').toUpperCase() !== 'BOTH') {
        fail(line, 'Use one-way mode fills only.', '仅支持单向持仓的成交记录。');
      }
      const fee = get('fee').toUpperCase();
      if (has('feecoin') ? get('feecoin').toUpperCase() !== 'USDT' : !fee.endsWith('USDT')) {
        fail(line, 'Binance fees must be explicitly denominated in USDT.',
          '币安手续费必须明确标注为 USDT，不支持其他币种抵扣。');
      }
      // Some exports place the units directly after each amount.
      function amount(name, unit) {
        const text = get(name).toUpperCase();
        return /[A-Z]/.test(unit) && text.endsWith(unit) ? text.slice(0, -unit.length).trim() : text;
      }
      const time = utcTime(get('dateutc'), line, fail);
      const side = get('side').toUpperCase();
      // Second-resolution exports can lose the order of entries and exits.
      // Never infer an order from the direction the spreadsheet was sorted.
      const stamp = symbol + '|' + time.slice(0, 19) + '.' + time.slice(20).padEnd(3, '0');
      if (directions.has(stamp) && directions.get(stamp) !== side) {
        fail(line, 'Opposite fills share a timestamp. Use the generic template with verified execution order.',
          '同一合约同一时刻有买卖成交。请核实先后顺序后使用通用逐笔成交模板。');
      }
      directions.set(stamp, side);
      const fill = {
        line, fields, time, symbol, side, price: amount('price', 'USDT'),
        qty: amount('quantity', symbol.slice(0, -4)), fee: amount('fee', 'USDT'),
        reportedGross: amount('realizedprofit', 'USDT'), funding: '0',
      };
      if (has('tradeid')) fill.id = get('tradeid');
      return fill;
    });
    return {
      format: 'fills',
      rows: fills,
      warnings: [[
        'Binance Trade History excludes funding. P&L includes trading fees only. Use complete one-way positions.',
        '币安成交历史不含资金费，盈亏仅扣交易手续费。请使用开平仓完整的单向持仓记录。',
      ]],
    };
  }

  globalThis.TradeBinance = { matches, normalize, isIncome, funding };
})();
