(() => {
  'use strict';

  if (typeof module === 'object' && module.exports) require('./simulation.js');

  function checkInitial(initial) {
    if (!Number.isFinite(initial) || initial <= 0) {
      throw new RangeError('Initial balance must be positive and finite.');
    }
  }

  // Trades are ordered by close time. The curve cannot reveal intratrade losses.
  function summarize(trades, initial) {
    checkInitial(initial);
    const curve = [];
    const symbols = new Map();
    const positive = [];
    let gross = 0, fee = 0, funding = 0, net = 0;
    let peak = initial, maxDrawdown = 0;
    let profits = 0, losses = 0, lossAmount = 0;
    let streak = 0, longestLossStreak = 0;

    for (const trade of trades) {
      const { symbol, time, net: pnl } = trade;
      gross += trade.gross;
      fee += trade.fee;
      funding += trade.funding;
      net += pnl;

      const balance = initial + net;
      peak = Math.max(peak, balance);
      const drawdown = (peak - balance) / peak;
      maxDrawdown = Math.max(maxDrawdown, drawdown);
      curve.push({ time, balance, drawdown });

      if (pnl > 0) {
        profits += pnl;
        positive.push(pnl);
      } else if (pnl < 0) {
        losses++;
        lossAmount -= pnl;
      }
      streak = pnl < 0 ? streak + 1 : 0;
      longestLossStreak = Math.max(longestLossStreak, streak);

      const group = symbols.get(symbol) || { symbol, net: 0, count: 0 };
      group.net += pnl;
      group.count++;
      symbols.set(symbol, group);
    }

    const wins = positive.length;
    const bySymbol = [...symbols.values()].sort((a, b) => b.count - a.count);
    // Static attribution only. Removing winners does not change any other trade.
    positive.sort((a, b) => b - a);
    const withoutTop5 = positive.slice(5).reduce((sum, pnl) => sum + pnl, 0) - lossAmount;
    return {
      net, gross, fee, funding, wins, losses,
      winRate: trades.length ? wins / trades.length : null,
      profitFactor: losses ? profits / lossAmount : null,
      payoff: wins && losses ? (profits / wins) / (lossAmount / losses) : null,
      expectancy: trades.length ? net / trades.length : null,
      maxDrawdown, longestLossStreak, withoutTop5, curve, bySymbol,
    };
  }

  // Keep the original summary API and its work budget for existing callers.
  function monteCarlo(trades, initial, runs = 1000, seed = 42) {
    checkInitial(initial);
    if (!Number.isSafeInteger(runs) || runs <= 0) {
      throw new RangeError('Runs must be a positive integer.');
    }
    if (!trades.length) return { p50: null, p95: null, worst: null, runs: 0 };
    const requested = Math.min(runs, Math.max(1, Math.floor(5_000_000 / trades.length)));
    const { drawdown, runs: actual } = globalThis.TradeSimulation.run(trades, initial, {
      runs: requested, seed, method: 'shuffle'
    });
    return { p50: drawdown.p50, p95: drawdown.p95, worst: drawdown.worst, runs: actual };
  }

  globalThis.TradeMetrics = { summarize, monteCarlo };
})();
