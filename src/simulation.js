(() => {
  'use strict';

  // Bound work on very large imports by reducing repetitions, never by
  // discarding trades. The caller displays both requested and actual counts.
  const budget = 20_000_000;
  const reportDefaults = Object.freeze({method:'block',runs:10000,block:5,exposure:1,floor:.9});
  const repetitions = (requested, cost) => Math.min(requested, Math.max(1, Math.floor(budget / cost)));
  const residualOf = (a,b,sum) => Math.abs(a) >= Math.abs(b) ? (a - sum) + b : (b - sum) + a;

  // Keep the shuffle sequence reproducible across the two stress-test views.
  function generator(seed) {
    let state = (seed >>> 0) || 0x9e3779b9;
    return () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 4294967296;
    };
  }

  function shuffle(values, random) {
    for (let i = values.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      const tmp = values[i];
      values[i] = values[j];
      values[j] = tmp;
    }
  }

  function distribution(values, lowerIsWorse = false) {
    values.sort((a, b) => a - b);
    const percentile = p => values[Math.ceil(values.length * p / 100) - 1];
    return { p05: percentile(5), p50: percentile(50), p95: percentile(95),
      worst: lowerIsWorse ? values[0] : values.at(-1), values };
  }

  // The overview and the full distribution use the same bin edges. Streaks
  // are discrete, so include the last integer before dividing up the range.
  function histogram({values,p95}, discrete = false) {
    const min = values[0], max = values.at(-1);
    const count = min===max ? 1 : discrete ? Math.min(22,max-min+1) : 22;
    const span = (max-min+Number(discrete) || 1)/count;
    const index = value=>Math.min(count-1,Math.floor((value-min)/span));
    const bins = Array(count).fill(0);
    for (const value of values) bins[index(value)]++;
    return {min,max,span,bins,p95Bin:index(p95)};
  }

  // One-sided test of a positive mean against zero. Resample centered
  // consecutive trades in circular blocks to preserve short-range dependence.
  // Use the whole original sample, regardless of the scenario horizon or size.
  function meanTest(values, total, block, requested, seed) {
    const n = values.length;
    const mean = total / n;
    const unavailable = (status, runs = 0) => ({ status, mean, block, runs, pValue: null });
    // These are reporting safeguards, not universal sample-size guarantees.
    if (n < 30 || n < 5 * block) return unavailable('small');
    if (values.every(v => v === values[0])) return unavailable('constant');
    const runs = repetitions(requested, Math.ceil(n / block));
    if (runs < 199) return unavailable('few-runs');

    // Prefix sums let each sampled block contribute in constant time.
    const prefix = new Float64Array(n + 1);
    let scale = 0;
    for (let i = 0; i < n; i++) {
      prefix[i+1] = prefix[i] + (values[i] - mean);
      scale += Math.abs(values[i]);
    }
    const tolerance = 16 * Number.EPSILON * scale;
    const random = generator(seed ^ 0x85ebca6b);
    let upper = 0, low = Infinity, high = -Infinity;
    for (let run = 0; run < runs; run++) {
      let sum = 0;
      for (let i = 0; i < n; i += block) {
        const start = Math.floor(random() * n);
        const end = start + Math.min(n - i, block);
        const stop = end <= n ? prefix[end] : prefix[n] + prefix[end-n];
        sum += stop - prefix[start];
      }
      low = Math.min(low, sum);
      high = Math.max(high, sum);
      if (sum >= total - tolerance) upper++;
    }
    if (high - low <= tolerance) return unavailable('degenerate', runs);
    // Finite Monte Carlo smoothing. This remains an approximate bootstrap test.
    return { status: 'ok', mean, block, runs, pValue: (upper + 1) / (runs + 1) };
  }

  function checkCount(value, limit, label) {
    if (!Number.isSafeInteger(value) || value < 1 || value > limit) {
      throw new RangeError(label + ' must be an integer from 1 to ' + limit + '.');
    }
  }

  function run(trades, initial, options = {}) {
    if (!Array.isArray(trades) || !trades.length) throw new RangeError('Closed trades are required.');
    const n = trades.length;
    const { runs: requestedRuns = 10000, seed = 42, method = 'shuffle',
      block: requestedBlock = 5, horizon = n, exposure = 1, floor = 0.5 } = options;
    if (!Number.isFinite(initial) || initial <= 0) throw new RangeError('Invalid starting balance.');
    if (!Number.isFinite(exposure) || exposure <= 0) throw new RangeError('Invalid exposure.');
    if (!Number.isFinite(floor) || floor < 0 || floor >= 1) throw new RangeError('Invalid floor fraction.');
    if (method !== 'shuffle' && method !== 'block') throw new RangeError('Unknown resampling method.');
    if (!Number.isSafeInteger(seed)) throw new RangeError('The seed must be an integer.');
    checkCount(requestedRuns, 100000, 'Runs');
    checkCount(horizon, method === 'shuffle' ? n : 1000000, 'Horizon');
    checkCount(requestedBlock, Number.MAX_SAFE_INTEGER, 'Block size');
    const block = Math.min(requestedBlock, n);
    const amounts = trades.map(t => t.net);
    let total = 0, correction = 0, maxAbs = 0;
    for (const value of amounts) {
      if (!Number.isFinite(value)) throw new RangeError('Invalid net P&L.');
      const next = total + value;
      correction += residualOf(total, value, next);
      total = next;
      maxAbs = Math.max(maxAbs, Math.abs(value));
    }
    total += correction;
    const bound = maxAbs * Math.max(n, horizon) * Math.max(3, exposure);
    if (!Number.isFinite(initial + bound) || !Number.isFinite(bound / initial)) {
      throw new RangeError('Amounts exceed simulation precision.');
    }

    const permute = method === 'shuffle';
    const runs = repetitions(requestedRuns, permute ? n : horizon);
    const random = generator(seed);
    const values = permute ? amounts.slice() : amounts;
    const ending = [], depths = [], streaks = [], samplePaths = [];
    const intervals = Math.min(99, horizon);
    const pathSteps = Array.from({ length: intervals + 1 }, (_, i) => Math.round(i * horizon / intervals));
    const scales = [...new Set([0.5, 1, 1.5, 2, 3, exposure])].sort((a, b) => a - b);
    const hits = scales.map(scale => ({ exposure: scale, ruin: 0, floor: 0 }));
    const floorLoss = initial * (1 - floor);

    for (let run = 0; run < runs; run++) {
      if (permute) shuffle(values, random);
      const path = run < 32 ? [0] : null;
      let net = 0, sum = 0, residual = 0, minimum = 0, peak = initial, depth = 0;
      let streak = 0, longest = 0, index = 0;
      for (let step = 1; step <= horizon; step++) {
        if (!permute && (step-1) % block === 0) index = Math.floor(random() * n);
        const amount = values[index++];
        if (index === n) index = 0;
        // Compensated addition matters at a boundary. 1,000 successive losses
        // of 0.01 must count as exhausting a balance of 10 in either method.
        const next = sum + amount;
        residual += residualOf(sum, amount, next);
        sum = next;
        net = permute && step === n ? total : sum + residual;
        minimum = Math.min(minimum, net);
        const change = exposure * net;
        const balance = initial + change;
        peak = Math.max(peak, balance);
        depth = Math.max(depth, (peak - balance) / peak);
        streak = amount < 0 ? streak + 1 : 0;
        longest = Math.max(longest, streak);
        if (path && step === pathSteps[path.length]) path.push(change);
      }
      if (path) samplePaths.push(path);
      ending.push(exposure * net);
      depths.push(depth);
      streaks.push(longest);
      // Apply every exposure to the same path minimum. Paths continue past
      // zero so drawdown can exceed 100%. No exchange liquidation rules apply.
      for (const row of hits) {
        const loss = -minimum * row.exposure;
        const tolerance = 8 * Number.EPSILON * loss;
        if (loss + tolerance >= initial) row.ruin++;
        if (loss + tolerance >= floorLoss) row.floor++;
      }
    }
    const riskByExposure = hits.map(row => ({
      exposure: row.exposure, ruinRate: row.ruin / runs, floorRate: row.floor / runs,
    }));
    const { ruinRate, floorRate } = riskByExposure.find(row => row.exposure === exposure);
    return {
      runs, requestedRuns, horizon, method, block, exposure, floor, seed, ruinRate, floorRate,
      ending: distribution(ending, true), drawdown: distribution(depths), streak: distribution(streaks),
      samplePaths, pathSteps, riskByExposure,
      significance: meanTest(amounts, total, block, requestedRuns, seed),
    };
  }

  globalThis.TradeSimulation = { run, reportDefaults, histogram };
})();
