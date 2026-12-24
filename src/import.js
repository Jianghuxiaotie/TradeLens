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
    entryTime: ['entrytime', 'entrydate', 'opentime', 'opendate', '开仓时间', '开仓日期', '入场时间'],
  };
  const names = new Map();
  for (const [key, values] of Object.entries(aliases)) {
    for (const value of [key, ...values]) names.set(value, key);
  }

  // Keep the physical starting line of each record, including quoted multiline cells.
  function* records(source, fail, delimiter = ',') {
    const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    let line = 1, start = 1, fields = [], cell = '', quoted = false, closed = false;
    for (let i = 0; i <= text.length; i++) {
      const char = text[i] ?? '\n';
      if (quoted) {
        if (char !== '"') cell += char;
        else if (text[i + 1] === '"') { cell += '"'; i++; }
        else { quoted = false; closed = true; }
      } else if (char === delimiter || char === '\n') {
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

  function trade({ time, symbol, side, gross, fee, funding, id = null, entryTime = null }) {
    return { time, symbol, side, gross: cash(gross), fee: cash(fee),
      funding: cash(funding), net: cash(gross - fee + funding),
      ...(id === null ? {} : {id}), ...(entryTime === null ? {} : {entryTime}) };
  }

  function closeRounds(rows, fail, timing) {
    const positions = new Map();
    const trades = [];
    for (const fill of rows) {
      const { time, symbol, side, qty, price, fee, funding, line, reportedGross } = fill;
      if (fill.payment) {
        const active = positions.get(symbol);
        if (!active || time === active.opened) {
          fail(line, 'Funding CSV has a payment outside an unambiguous open position. Check both date ranges.',
            '资金流水中有费用无法明确归属到持仓，请核对两份文件的时间范围和开平仓时间。');
        }
        active.funding += funding;
        continue;
      }
      const position = positions.get(symbol) ??
        { line, symbol, side, opened: time, qty: 0n, gross: 0n, fee: 0n, funding: 0n, reported: 0n, checks: 0n };
      if (reportedGross !== undefined) {
        if (position.side === side && reportedGross !== 0n) {
          fail(line, 'Realized profit mismatch on entry. Check for missing fills or hedge mode.',
            '开仓时出现已实现盈亏，请检查是否漏掉成交或使用双向持仓。');
        }
        position.reported += reportedGross;
        position.checks++;
      }
      const delta = side === 'Long' ? qty : -qty;
      position.qty += delta;
      if ((position.side === 'Long' ? position.qty : -position.qty) < 0n) {
        fail(line, 'Split a reversal into separate close and open fills.', '请将反手成交拆为先平仓、再开仓两笔。');
      }
      position.gross -= delta * price;
      position.fee += fee;
      position.funding += funding;
      if (position.qty === 0n) {
        // Exchange P&L is a cross-check, never a second source of income.
        // Allow one micro-unit of settlement rounding per execution.
        const difference = position.gross - position.reported;
        if (position.checks && (difference < 0n ? -difference : difference) > position.checks * 10n ** 30n) {
          fail(line, 'Realized profit mismatch. Check the export range and position mode.',
            '重算盈亏与交易所已实现盈亏不符。请检查导出区间及持仓模式。');
        }
        trades.push(trade({ ...position, time, entryTime: timing ? position.opened : null }));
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

  function* checkedRecords(csv, width, fail) {
    for (const record of csv) {
      if (record.fields.length !== width) {
        fail(record.line, 'Column count differs from header.', '列数与表头不一致。');
      }
      yield record;
    }
  }

  function* standardRows(csv, index) {
    for (const { line, fields } of csv) {
      const row = { line, fields };
      for (const [name, i] of index) row[name] = fields[i];
      yield row;
    }
  }

  function layout(header, csv, fail) {
    const adapters = [
      ['Binance', globalThis.TradeBinance],
      ['OKX', globalThis.TradeOKX],
      ['Bybit', globalThis.TradeBybit],
    ];
    const matches = adapters.filter(([, adapter]) => adapter?.matches(header.fields));
    if (!matches.length) {
      const { index, format } = columns(header, fail);
      return { format, rows: standardRows(csv, index), metadata: {}, index };
    }
    if (matches.length > 1) {
      fail(header.line, 'Ambiguous exchange format. Use a single export.', '交易所格式冲突，请使用单一来源的导出文件。');
    }
    const [exchange, adapter] = matches[0];
    const source = Array.from(csv);
    if (!source.length) fail(header.line, 'No data rows.', '没有交易数据行。');
    const result = adapter.normalize(header.fields, source, fail);
    const notes = result.warnings ?? [];
    return {
      format: result.format,
      rows: result.rows,
      metadata: {
        exchange, notes,
        netOnly: Boolean(result.netOnly), fundingMissing: exchange === 'Binance',
      },
    };
  }

  function read(text, fail) {
    const csv = records(globalThis.TradeOKX?.prepare(text) ?? text, fail);
    const header = csv.next().value;
    if (!header) fail(1, 'Empty CSV.', 'CSV 为空。');
    return { header, csv: checkedRecords(csv, header.fields.length, fail),
      income: globalThis.TradeBinance?.isIncome?.(header.fields) };
  }

  function payments({ header, csv }, fail) {
    const parsed = globalThis.TradeBinance.funding(header.fields, Array.from(csv), fail);
    const unique = new Map();
    for (const payment of parsed) {
      const { line, symbol, id } = payment;
      const time = timestamp(payment.time);
      const amount = decimal(payment.funding);
      if (!Number.isFinite(time) || amount === null) {
        fail(line, 'Invalid funding time or amount.', '资金流水中的时间或金额无效。');
      }
      const funding = amount * unit;
      const previous = unique.get(id);
      if (previous && (previous.symbol !== symbol || previous.time !== time || previous.funding !== funding)) {
        fail(line, 'Conflicting funding transaction ID.', '同一资金流水编号存在冲突。');
      }
      unique.set(id,{ payment:true, line, time, symbol, funding });
    }
    return { entries: unique.values(), count: unique.size, duplicates: parsed.length - unique.size };
  }

  function errorAt(lang) {
    return (line, en, zh) => {
      throw new Error(lang === 'zh' ? '第 ' + line + ' 行 · ' + zh : 'Line ' + line + ' · ' + en);
    };
  }

  function parse(text, lang = 'en', secondText, {audit=false,timing=false} = {}) {
    const fail = errorAt(lang);
    let main = read(text, fail);
    let extra = secondText === undefined ? null : read(secondText, fail);
    if (main.income) [main, extra] = [extra, main];
    if (!main || main.income || (extra && (!extra.income || !globalThis.TradeBinance.matches(main.header.fields)))) {
      fail(1, 'Select one CSV or pair Binance Trade History with Transaction History.',
        '请选择一个 CSV，或同时选择币安成交历史和资金流水。');
    }
    const { header, csv } = main;
    const { rows: normalized, format, metadata, index } = layout(header, csv, fail);
    const fills = format === 'fills';
    if (audit && (!index || fills)) fail(header.line, 'Audit mode requires a generic closed-trade CSV.', '盲验模式只接受通用已平仓交易 CSV。');
    const rows = [], seen = new Map();
    let duplicates = 0;
    for (const input of normalized) {
      const { line } = input;
      function amount(name, positive = false) {
        if (input[name] === undefined && (name === 'fee' || name === 'funding')) return 0n;
        const value = decimal(input[name]);
        if (value === null || (positive && value <= 0n) || ((name === 'fee' || name === 'closingFee') && value < 0n)) {
          fail(line, 'Invalid amount in ' + name, '金额或数量无效 ' + name);
        }
        return value;
      }
      const time = timestamp(input.time);
      if (!Number.isFinite(time)) fail(line, 'Invalid date or time.', '日期或时间无效。');
      const entryTime = (audit || timing) && input.entryTime ? timestamp(input.entryTime) : null;
      if (entryTime !== null && (!Number.isFinite(entryTime) || entryTime > time)) {
        fail(line, 'Invalid entry time or entry after close.', '开仓时间无效或晚于平仓。');
      }
      const symbol = input.symbol.toUpperCase();
      if (!/^[A-Z0-9][A-Z0-9._:/-]{0,47}$/.test(symbol)) fail(line, 'Invalid symbol.', '合约名称无效。');
      const direction = input.side.toLowerCase();
      const long = fills ? ['buy', '买入', '买'] : ['long', '多', '多头', '做多'];
      const short = fills ? ['sell', '卖出', '卖'] : ['short', '空', '空头', '做空'];
      const side = long.includes(direction) ? 'Long' : short.includes(direction) ? 'Short' : null;
      if (!side) {
        if (fills) fail(line, 'Expected Buy or Sell.', '成交方向应为买入或卖出。');
        fail(line, 'Expected Long or Short.', '持仓方向应为多或空。');
      }
      if (input.id !== undefined) {
        const id = input.id;
        if (!id) fail(line, 'Empty id.', '缺少成交编号。');
        const key = symbol + '|' + id;
        const record = JSON.stringify(input.fields ?? { ...input, line: undefined });
        if (seen.has(key)) {
          if (seen.get(key) !== record) fail(line, 'Conflicting rows for the same id.', '同一编号的记录存在冲突。');
          duplicates++;
          continue;
        }
        seen.set(key, record);
      }
      const id = audit ? input.id ?? null : null;
      const row = { line, time, symbol, side, id, entryTime, fee: amount('fee') * unit, funding: amount('funding') * unit };
      if (input.closingFee !== undefined) row.fee += amount('closingFee') * unit;
      if (fills) {
        const reportedGross = input.reportedGross === undefined ? undefined : amount('reportedGross') * unit;
        rows.push({ ...row, price: amount('price', true), qty: amount('qty', true), reportedGross });
      } else {
        const gross = input.net === undefined ? amount('gross') * unit : amount('net') * unit + row.fee - row.funding;
        rows.push({ ...row, gross });
      }
    }
    if (!rows.length) fail(header.line, 'No data rows.', '没有交易数据行。');
    if (extra) {
      const { entries, count, duplicates: skipped } = payments(extra, fail);
      duplicates += skipped;
      // Stable sorting puts equal-time payments after executions. A payment at
      // entry or exit cannot be assigned safely with second-resolution exports.
      for (const entry of entries) rows.push(entry);
      metadata.fundingMissing = false;
      metadata.notes = [[
        'Matched ' + count + ' funding payments. Check that both exports cover the same account and period.',
        '已匹配 ' + count + ' 条资金费流水，请确认两份文件来自同一账户且覆盖相同时段。',
      ]];
    }
    if (metadata.notes) metadata.warnings = metadata.notes.map(pair => pair[lang === 'zh' ? 1 : 0]);
    rows.sort((a, b) => a.time - b.time);
    const trades = fills ? closeRounds(rows, fail, timing) : rows.map(trade);
    if (audit) {
      for (const [i,row] of trades.entries()) {
        const {gross,fee,funding} = rows[i];
        // Generic audit amounts have 18 decimal places. Keep exact net units for settlement.
        row.netUnits = String((gross - fee + funding) / unit);
        row.id ??= null;
        row.entryTime ??= null;
      }
      metadata.audit = {
        hasFee: index.has('fee'), hasFunding: index.has('funding'),
        hasId: index.has('id'), hasEntry: index.has('entryTime'),
      };
    }
    return { trades, format, duplicates, ...metadata };
  }

  function columnsOf(text, lang = 'en', delimiter = ',') {
    const fail = errorAt(lang);
    const recordsOnly = records(text,fail,delimiter);
    const header = recordsOnly.next().value?.fields;
    if (!header) fail(1,'Empty CSV.','CSV 为空。');
    return { header, rows: Array.from(checkedRecords(recordsOnly,header.length,fail)) };
  }

  globalThis.TradeCSV = { parse, timestamp, columnsOf };
})();
