(() => {
  'use strict';

  // Represent each imported decimal exactly at a common precision. Even a
  // tiny rounding residual can shift the first nonprofitable rank by one.
  function places(value) {
    const text = String(value);
    const e = text.indexOf('e');
    const point = text.indexOf('.');
    const end = e < 0 ? text.length : e;
    return (point < 0 ? 0 : end - point - 1) - (e < 0 ? 0 : Number(text.slice(e + 1)));
  }

  function units(value, precision) {
    const text = String(value);
    const e = text.indexOf('e');
    const digits = (e < 0 ? text : text.slice(0, e)).replace('.', '');
    return BigInt(digits) * 10n ** BigInt(precision - places(value));
  }

  function analyze(trades, feeMultiple = 1) {
    if (!Array.isArray(trades)) throw new TypeError('Expected an array of closed trades.');
    if (!Number.isFinite(feeMultiple) || feeMultiple < 0) {
      throw new RangeError('Fee multiplier must be finite and nonnegative.');
    }
    let precision = 0;
    for (const { net, fee } of trades) {
      if (!Number.isFinite(net) || !Number.isFinite(fee) || fee < 0) {
        throw new RangeError('Expected finite net P&L and nonnegative fees.');
      }
      precision = Math.max(precision, places(net), places(fee));
    }
    const extra = Math.max(0, places(feeMultiple));
    const base = 10n ** BigInt(extra);
    const increase = units(feeMultiple, extra) - base;
    const money = value => Number(value + 'e-' + (precision + extra));

    let total = 0n, fees = 0n;
    const ranked = [];
    trades.forEach(({ net, fee }, index) => {
      const cost = units(fee, precision);
      const adjusted = units(net, precision) * base - cost * increase;
      fees += cost;
      total += adjusted;
      if (adjusted > 0n) ranked.push({ index, adjusted });
    });

    // Rank after repricing. Removing a trade also removes its own costs.
    ranked.sort((a, b) => a.adjusted === b.adjusted ? a.index - b.index :
      a.adjusted > b.adjusted ? -1 : 1);
    const winners = ranked.length;
    const order = ranked.map(row => row.index);
    const prefix = [0n];
    for (const { adjusted } of ranked) prefix.push(prefix.at(-1) + adjusted);
    const threshold = prefix.findIndex(removed => removed >= total);

    function at(k) {
      if (!Number.isInteger(k) || k < 0 || k > winners) {
        throw new RangeError('Omitted count must be an integer between zero and the number of winners.');
      }
      // Each winning trade is omitted with probability k / winners. Keep the
      // numerator exact until the last division to handle cancellation.
      const remaining = money(total - prefix[k]);
      const randomMean = k === 0 || k === winners ? remaining :
        money(total * BigInt(winners) - prefix[winners] * BigInt(k)) / winners;
      return { remaining, randomMean, removed: money(prefix[k]) };
    }

    // Use the sum of winning outcomes. Total net P&L can be zero or negative.
    function share(k) {
      const { removed } = at(k);
      return winners ? removed / money(prefix[winners]) : null;
    }

    const original = total + fees * increase;
    const feeTotal = money(fees * base);
    const feeLimit = original > 0n && fees > 0n ? 1 + money(original) / feeTotal : null;
    return { total: money(total), feeTotal, feeLimit, winners, threshold, at, share, order };
  }

  globalThis.TradeBreakpoint = { analyze };
})();
