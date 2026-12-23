(() => {
  'use strict';

  // The Position history CSV's Pnl is the closing P&L before costs.
  // The Realized PnL displayed in the positions UI already includes them.
  const fields = {
    'position update time': 'time', '仓位更新时间': 'time',
    'instrument name': 'symbol', '交易产品': 'symbol',
    'margin currency': 'currency', '保证金币种': 'currency',
    'direction': 'side', '持仓方向': 'side',
    'pnl': 'gross', '收益额': 'gross',
    'fee': 'fee', '累计手续费': 'fee',
    'funding fee': 'funding', '累计资金费用': 'funding',
    'liquidation clearance fee': 'liquidation', '强平清算费': 'liquidation',
    'type': 'type', '平仓类型': 'type',
  };
  const updated = /^(position update time|仓位更新时间)\s*(.*)$/i;
  const key = label => label.trim().replace(/\s+/g, ' ').toLowerCase();

  // Some downloads have a non-CSV account line with embedded JSON. Keep just
  // the export offset, leaving a blank line for accurate source line numbers.
  function prepare(text) {
    const match = /^([^\r\n]+)(\r\n?|\n)([^\r\n]+)/.exec(text);
    if (!match) return text;
    const [, meta, newline, header] = match;
    if (!/(user\s*id|用户\s*ID|userDownloadTimeZone|account type|账户类型)/i.test(meta) ||
        !/(position create time|仓位创建时间)/i.test(header) ||
        !/(position update time|仓位更新时间)/i.test(header)) return text;
    const offset = /userDownloadTimeZone/i.test(meta)
      ? /userDownloadTimeZone["\s]*:\s*"*([+-]?\d{1,2}(?::\d{2})?)"*\s*[,}]/i.exec(meta)?.[1] ?? 'unknown'
      : /(?:time\s*zone|时区)\s*[:：]\s*(?:UTC|GMT)\s*([+-]\d{1,2}(?::\d{2})?)\s*(?:,|$)/i.exec(meta)?.[1];
    const labels = offset ? header.replace(/(position update time|仓位更新时间)(?=["\s]*(?:,|$))/i, '$1 (UTC' + offset + ')') : header;
    return newline + labels + text.slice(match[0].length);
  }

  function matches(headers) {
    return headers.some(label => updated.test(key(label))) &&
      headers.some(label => ['instrument name', '交易产品', 'position create time', '仓位创建时间'].includes(key(label)));
  }

  function timeOffset(suffix, fail) {
    if (!suffix) return '';
    const match = /^[（(]?(?:utc|gmt)(?:([+-]?)(\d{1,2})(?::([0-5]\d))?)?[）)]?$/i.exec(suffix);
    if (!match || Number(match[2]) > 14) {
      fail(1, 'Unsupported OKX time zone. Export in UTC.', '无法识别欧易时区，请按 UTC 导出。');
    }
    const [, sign, hours = '0', minutes = '00'] = match;
    return (sign || '+') + hours.padStart(2, '0') + ':' + minutes;
  }

  function normalize(headers, rows, fail) {
    const index = new Map();
    let zone = '';
    headers.forEach((header, i) => {
      const label = key(header);
      const time = updated.exec(label);
      if (time) zone = timeOffset(time[2], fail);
      const name = fields[time ? time[1] : label];
      if (!name) return;
      if (index.has(name)) fail(1, 'Duplicate OKX column.', '欧易列名重复。');
      index.set(name, i);
    });
    if (Object.values(fields).some(name => !index.has(name)) ||
        headers.some(h => /^(?:realized|net)\s*p(?:n|&)l$|^已实现收益$/i.test(h))) {
      fail(1, 'Use OKX Position history with Pnl and separate fees.', '请使用包含收益额和各项费用的欧易仓位历史。');
    }

    let assumedUTC = false;
    const trades = rows.map(({ fields, line }) => {
      const get = name => fields[index.get(name)];
      const symbol = get('symbol').toUpperCase();
      if (get('currency').toUpperCase() !== 'USDT' || !/^[A-Z0-9]+-USDT-SWAP$/.test(symbol)) {
        fail(line, 'Only OKX USDT perpetuals are supported.', '仅支持欧易 USDT 永续合约。');
      }
      if (!['close all', 'fully closed', 'full close', '全部平仓', '完全平仓'].includes(key(get('type'))) ||
          !/^[+-]?0+(?:\.0+)?$/.test(get('liquidation'))) {
        fail(line, 'Use fully closed OKX positions with zero liquidation fees.',
          '只支持已全部平仓且强平清算费为零的欧易仓位。');
      }
      const fee = get('fee');
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(fee)) {
        fail(line, 'Invalid OKX fee.', '欧易手续费无效。');
      }
      if (Number(fee) > 0) {
        fail(line, 'Positive OKX fee rebates are unsupported.', '暂不支持手续费为正的欧易返佣记录。');
      }
      let time = get('time');
      if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(time) && !/^\d+$/.test(time)) {
        if (zone) time += zone;
        else assumedUTC = true;
      }
      return {
        line, time, symbol, side: get('side'), gross: get('gross'),
        fee: fee.replace(/^-/, ''), funding: get('funding'),
      };
    });
    const warnings = assumedUTC ? [[
      'No time zone found. OKX position update times are treated as UTC.',
      '未检测到时区，欧易仓位更新时间按 UTC 处理。',
    ]] : [];
    return { format: 'trades', rows: trades, warnings };
  }

  globalThis.TradeOKX = { prepare, matches, normalize };
})();
