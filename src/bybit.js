(() => {
  'use strict';

  const key = value => value.toLowerCase().replace(/\s/g, '');
  const costs = ['openingfee', 'closingfee', 'fundingfee'];
  const layouts = [
    { market: 'market', side: 'direction', time: 'closetime', pnl: 'realizedp&l',
      check: ['quantity', 'avgentryprice', 'avgexitprice'] },
    { market: 'market', side: 'tradetype', time: 'tradetime', pnl: 'realizedp&l',
      check: ['orderquantity', 'entryprice', 'exitprice'] },
    { market: 'contracts', side: 'closingdirection', time: 'tradetime(utc+0)', pnl: 'closedp&l',
      check: ['qty', 'entryprice', 'exitprice'] },
  ];

  function matches(headers) {
    const labels = headers.map(key);
    return (labels.includes('market') || labels.includes('contracts')) &&
      (labels.includes('realizedp&l') || labels.includes('closedp&l'));
  }

  // Bybit writes small decimal amounts in scientific notation, including 0E-8.
  // Expand negative exponents without a roundtrip through floating point.
  function amount(raw) {
    const match = /^([+-]?)(\d{1,24})(?:\.(\d{1,18}))?e-(\d{1,2})$/i.exec(raw);
    if (!match) return raw;
    const [, sign, integer, fraction = '', exponent] = match;
    const digits = integer + fraction;
    const point = integer.length - Number(exponent);
    if (point <= 0) return sign + '0.' + '0'.repeat(-point) + digits;
    return sign + digits.slice(0, point) + '.' + digits.slice(point);
  }

  function time(raw) {
    const match = /^(\d{1,2})(:\d{2}(?::\d{2})?) (\d{4}-\d{2}-\d{2})$/.exec(raw);
    if (!match) return raw;
    return match[3] + ' ' + match[1].padStart(2, '0') + match[2];
  }

  function positionSide(column, value) {
    const label = value.toLowerCase();
    if (label === 'long' || label === 'close long') return 'Long';
    if (label === 'short' || label === 'close short') return 'Short';
    // The old Closing Direction column identifies the closing order.
    if (column === 'closingdirection' && label === 'sell') return 'Long';
    if (column === 'closingdirection' && label === 'buy') return 'Short';
  }

  function usdtBreakdown(text) {
    if (!text) return true;
    try {
      const data = JSON.parse(text);
      return data !== null && typeof data === 'object' && !Array.isArray(data) &&
        Object.keys(data).every(unit => unit === 'USDT');
    } catch {
      return false;
    }
  }

  function normalize(headers, rows, fail) {
    const labels = headers.map(key);
    const has = name => labels.includes(name);
    if (new Set(labels).size !== labels.length) {
      fail(1, 'Duplicate Bybit column.', 'Bybit 列名重复。');
    }
    const found = layouts.filter(({market, side, time, pnl, check}) =>
      [market, side, time, pnl, ...check].every(has));
    if (found.length !== 1 || (has('closedp&l') && has('realizedp&l'))) {
      fail(1, 'Use a Bybit USDT Closed Positions or Closed P&L export.',
        '请使用 Bybit USDT 已平仓仓位或已平仓盈亏文件。');
    }
    const layout = found[0];
    const netOnly = !costs.every(has);
    const warnings = [[
      'Bybit net P&L already includes costs. Times without an offset are read as UTC. Each row counts as one close.',
      'Bybit 净盈亏已计入费用。无时区的时间按 UTC 读取。每行按一次平仓统计。',
    ]];
    if (netOnly) warnings.push([
      'Fee details are incomplete. Only net P&L is available.',
      '费用明细不完整，仅使用已结算的净盈亏。',
    ]);
    const result = rows.map(({ fields, line }) => {
      const get = name => fields[labels.indexOf(name)];
      const symbol = get(layout.market).toUpperCase();
      if (!/^[A-Z0-9]+USDT$/.test(symbol)) {
        fail(line, 'Use only Bybit linear USDT perpetuals.', '仅支持 Bybit USDT 永续合约。');
      }
      const side = positionSide(layout.side, get(layout.side));
      if (!side) {
        fail(line, 'Position side is unclear. Export Closed Positions with Long or Short.',
          '无法确认多空方向，请导出标明 Long 或 Short 的已平仓仓位。');
      }
      const row = { line, symbol, side, time: time(get(layout.time)), net: amount(get(layout.pnl)) };
      if (netOnly) return row;

      const details = ['cumopentradefeeinfo', 'cumclosedtradefeeinfo', 'cumclosedpzopenfeeinfo', 'cumclosedpztradefeeinfo'];
      if (details.some(name => !usdtBreakdown(get(name)))) {
        fail(line, 'Expected a USDT fee breakdown.', '手续费明细应为 USDT。');
      }
      row.fee = amount(get('openingfee'));
      row.closingFee = amount(get('closingfee'));
      // Bybit displays funding paid as positive. The ledger records cash received as positive.
      const paid = amount(get('fundingfee'));
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(paid)) {
        fail(line, 'Invalid Bybit Funding Fee.', 'Bybit 资金费无效。');
      }
      row.funding = paid.startsWith('-') ? paid.slice(1) : '-' + paid.replace(/^\+/, '');
      return row;
    });
    return { format: 'trades', rows: result, netOnly, warnings };
  }

  globalThis.TradeBybit = { matches, normalize };
})();
