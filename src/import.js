(() => {
  'use strict';

  const aliases = {
    time: ['timestamp', 'date', 'datetime', 'dateutc', 'timeutc', 'closetime', 'closedat',
      '时间', '日期', '成交时间', '平仓时间', '时间utc', '成交时间utc'],
    symbol: ['instrument', 'pair', 'market', '合约', '交易对', '品种', '标的'],
    side: ['direction', '方向', '交易方向', '买卖方向', '持仓方向'],
    gross: ['grosspnl', 'grossprofit', 'realizedpnl', '毛利', '毛盈亏', '已实现盈亏', '税费前盈亏'],
    price: ['fillprice', '成交价格', '价格', '成交价'],
    qty: ['quantity', 'size', 'filledqty', '数量', '成交数量', '成交量'],
    fee: ['fees', 'commission', 'tradingfee', '手续费', '佣金', '交易手续费'],
    funding: ['fundingfee', 'fundingpnl', '资金费', '资金费用'],
    id: ['tradeid', 'fillid', '成交编号', '成交id', '交易id'],
  };
  const names = new Map();
  for (const [key, values] of Object.entries(aliases)) {
    for (const value of [key, ...values]) names.set(value, key);
  }

  // Keep the physical starting line of each record, including quoted multiline cells.
  function* records(source, fail) {
    const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    let line = 1, start = 1, fields = [], cell = '', quoted = false, closed = false;
    for (let i = 0; i <= text.length; i++) {
      const char = text[i] ?? '\n';
      if (quoted) {
        if (char !== '"') cell += char;
        else if (text[i + 1] === '"') { cell += '"'; i++; }
        else { quoted = false; closed = true; }
      } else if (char === ',' || char === '\n') {
        fields.push(cell.trim());
        cell = '';
        closed = false;
        if (char === '\n') {
          if (fields.length > 1 || fields[0]) yield { line: start, fields };
          fields = [];
          start = line + 1;
        }
      } else if (char === '"' && !cell && !closed) {
        quoted = true;
      } else if (char === '"' || closed) {
        fail(start, 'Unexpected character in quoted CSV field.', 'CSV 引号格式错误。');
      } else {
        cell += char;
      }
      if (char === '\n') line++;
    }
    if (quoted) fail(start, 'Unclosed CSV quote.', 'CSV 引号未闭合。');
  }

  function columns({ fields, line }, fail) {
    const index = new Map();
    fields.forEach((label, i) => {
      const name = names.get(label.toLowerCase().replace(/[\s_()（）-]/g, ''));
      if (!name) return;
      if (index.has(name)) fail(line, 'Duplicate column ' + name, '列名重复 ' + name);
      index.set(name, i);
    });
    const fills = index.has('qty') || index.has('price');
    if (fills && index.has('gross')) {
      fail(line, 'Use gross or price and qty, not both.', '毛盈亏和逐笔成交字段不能混用。');
    }
    const required = fills ? ['price', 'qty'] : ['gross'];
    for (const name of ['time', 'symbol', 'side', ...required]) {
      if (!index.has(name)) fail(line, 'Missing column ' + name, '缺少列 ' + name);
    }
    return { index, format: fills ? 'fills' : 'trades' };
  }

  function timestamp(value) {
    if (/^\d{10}$/.test(value)) return Number(value) * 1000;
    if (/^\d{13}$/.test(value)) return Number(value);
    const iso = /^(\d{4}-\d{2}-\d{2})(?:[ T]([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d(?:\.\d{1,3})?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)?$/i;
    const match = iso.exec(value);
    if (!match) return NaN;
    const [, day, hh = '00', mm = '00', ss = ':00', zone = 'Z'] = match;
    // Date.parse silently carries an impossible date like February 30 into March.
    const date = new Date(day);
    if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== day) return NaN;
    return Date.parse(day + 'T' + hh + ':' + mm + ss + zone);
  }

  // Quantities and prices have 18 decimal places internally. Cash uses 36
  // so price × quantity stays exact until the final display numbers.
  const unit = 10n ** 18n;
  const cash = value => Number(value + 'e-36');

  function decimal(value) {
    if (!/^[+-]?(?:\d{1,24}(?:\.\d{0,18})?|\.\d{1,18})$/.test(value)) return null;
    const [whole, fraction = ''] = value.replace(/^[+-]/, '').split('.');
    const magnitude = BigInt(whole + fraction.padEnd(18, '0'));
    return value.startsWith('-') ? -magnitude : magnitude;
  }

  function trade({ time, symbol, side, gross, fee, funding }) {
    return { time, symbol, side, gross: cash(gross), fee: cash(fee),
      funding: cash(funding), net: cash(gross - fee + funding) };
  }

  function closeRounds(rows, fail) {
    const positions = new Map();
    const trades = [];
    for (const fill of rows) {
      const { time, symbol, side, qty, price, fee, funding, line } = fill;
      const position = positions.get(symbol) ??
        { line, symbol, side, qty: 0n, gross: 0n, fee: 0n, funding: 0n };
      const delta = side === 'Long' ? qty : -qty;
      position.qty += delta;
      if ((position.side === 'Long' ? position.qty : -position.qty) < 0n) {
        fail(line, 'Split a reversal into separate close and open fills.', '请将反手成交拆为先平仓、再开仓两笔。');
      }
      position.gross -= delta * price;
      position.fee += fee;
      position.funding += funding;
      if (position.qty === 0n) {
        trades.push(trade({ ...position, time }));
        positions.delete(symbol);
      } else {
        positions.set(symbol, position);
      }
    }
    if (positions.size) {
      fail(positions.values().next().value.line,
        'Unclosed position. Include all fills from entry through exit.', '存在未平仓合约，请提供开仓至平仓的完整成交记录。');
    }
    return trades;
  }

  function parse(text, lang = 'en') {
    function fail(line, en, zh) {
      throw new Error(lang === 'zh' ? '第 ' + line + ' 行 · ' + zh : 'Line ' + line + ' · ' + en);
    }
    const csv = records(text, fail);
    const header = csv.next().value;
    if (!header) fail(1, 'Empty CSV.', 'CSV 为空。');
    const { index, format } = columns(header, fail);
    const fills = format === 'fills';
    const rows = [], seen = new Map();
    let duplicates = 0;
    for (const { line, fields } of csv) {
      if (fields.length !== header.fields.length) {
        fail(line, 'Column count differs from header.', '列数与表头不一致。');
      }
      const get = name => fields[index.get(name)];
      function amount(name, positive = false) {
        if (!index.has(name)) return 0n;
        const value = decimal(get(name));
        if (value === null || (positive && value <= 0n) || (name === 'fee' && value < 0n)) {
          fail(line, 'Invalid amount in ' + name, '金额或数量无效 ' + name);
        }
        return value;
      }
      const time = timestamp(get('time'));
      if (!Number.isFinite(time)) fail(line, 'Invalid date or time.', '日期或时间无效。');
      const symbol = get('symbol').toUpperCase();
      if (!/^[A-Z0-9][A-Z0-9._:/-]{0,47}$/.test(symbol)) fail(line, 'Invalid symbol.', '合约名称无效。');
      const direction = get('side').toLowerCase();
      const long = fills ? ['buy', '买入', '买'] : ['long', '多', '多头', '做多'];
      const short = fills ? ['sell', '卖出', '卖'] : ['short', '空', '空头', '做空'];
      const side = long.includes(direction) ? 'Long' : short.includes(direction) ? 'Short' : null;
      if (!side) {
        if (fills) fail(line, 'Expected Buy or Sell.', '成交方向应为买入或卖出。');
        fail(line, 'Expected Long or Short.', '持仓方向应为多或空。');
      }
      if (index.has('id')) {
        const id = get('id');
        if (!id) fail(line, 'Empty id.', '缺少成交编号。');
        const key = symbol + '|' + id;
        const record = JSON.stringify(fields);
        if (seen.has(key)) {
          if (seen.get(key) !== record) fail(line, 'Conflicting rows for the same id.', '同一编号的记录存在冲突。');
          duplicates++;
          continue;
        }
        seen.set(key, record);
      }
      const row = { line, time, symbol, side, fee: amount('fee') * unit, funding: amount('funding') * unit };
      if (fills) rows.push({ ...row, price: amount('price', true), qty: amount('qty', true) });
      else rows.push({ ...row, gross: amount('gross') * unit });
    }
    if (!rows.length) fail(header.line, 'No data rows.', '没有交易数据行。');
    rows.sort((a, b) => a.time - b.time);
    return { trades: fills ? closeRounds(rows, fail) : rows.map(trade), format, duplicates };
  }

  globalThis.TradeCSV = { parse };
})();
