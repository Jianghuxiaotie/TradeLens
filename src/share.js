(() => {
  'use strict';

  const ink = '#f6f7ff', muted = '#b1badb', violet = '#b19fff';
  const peach = '#ffaf7a', mint = '#5be7bf';
  const count = n => n.toLocaleString('en-US');

  function percent(fraction) {
    const magnitude = Math.abs(fraction) * 100;
    if (magnitude === 0) return '0%';
    if (magnitude < 0.05) return fraction < 0 ? '>−0.05%' : '<0.05%';
    const value = magnitude > 99999 ? magnitude.toExponential(1) :
      magnitude.toLocaleString('en-US', { maximumFractionDigits: 1 });
    return (fraction < 0 ? '−' : '') + value + '%';
  }

  // Draw from aggregate values only. Never capture the dashboard or its DOM.
  function draw(canvas, model) {
    const { zh, demo, beforeFunding, feeMultiple, threshold, winners, totalTrades,
      k, remaining, randomMean, points } = model;
    const t = (en, cn) => zh ? cn : en;
    canvas.width = 1200;
    canvas.height = 675;
    const ctx = canvas.getContext('2d');
    ctx.textBaseline = 'middle';

    function text(value, x, y, size, color, weight = 500, align = 'left', width = 1100) {
      ctx.font = weight + ' ' + size + 'px Inter, "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = align;
      ctx.fillStyle = color;
      ctx.fillText(value, x, y, width);
    }
    function box(x, y, w, h, radius, fill) {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, radius);
      ctx.fillStyle = fill;
      ctx.fill();
    }
    function stroke(points, color, width = 1, pattern = []) {
      ctx.beginPath();
      ctx.moveTo(...points[0]);
      for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]);
      ctx.lineJoin = 'round';
      ctx.lineWidth = width;
      ctx.setLineDash(pattern);
      ctx.strokeStyle = color;
      ctx.stroke();
    }
    function circle(x, y, r, fill) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    }

    const light = ctx.createRadialGradient(265, 315, 0, 265, 315, 860);
    light.addColorStop(0, '#2b2358');
    light.addColorStop(0.62, '#161c38');
    light.addColorStop(1, '#10162d');
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, 1200, 675);
    box(54, 34, 42, 42, 13, '#6a4cf5');
    ctx.lineCap = 'round';
    for (const [x,y] of [[64,52],[71,56],[79,49],[86,44]]) stroke([[x,63],[x,y]],ink,3.6);
    stroke([[64,45],[71,50],[79,43]],'#c9beff',3.2);
    text('TradeLens', 109, 56, 30, ink, 720);
    stroke([[284,40],[284,71]], '#56597e');
    text(t('Profit breakpoint','盈利临界点'), 307, 57, 25, violet, 620);
    const flags = [];
    if (demo) flags.push(t('Synthetic data','模拟数据'));
    if (beforeFunding) flags.push(t('Before funding','未计资金费'));
    flags.push(t('Fees ','手续费 ') + feeMultiple + '×');
    text(flags.join('   ·   '), 1145, 57, 19, muted, 550, 'right', 570);
    stroke([[54,104],[1146,104]], '#ffffff24');

    const n = count(threshold);
    text(t('What erases the profit?','错过几笔就不再盈利？'), 54, 162, 25, ink, 610);
    text(n, 48, 267, 150, peach, 720, 'left', 335);
    const wins = count(winners);
    text(t(threshold === 1 ? 'Miss the single biggest win.' : 'Miss the ' + n + ' biggest wins.',
      '按盈利从高到低剔除。'), 56, 363, 20, ink, 560, 'left', 370);
    text(t(wins + (winners === 1 ? ' winning trade' : ' winning trades') + ' in the sample',
      '样本中共有 ' + wins + ' 笔盈利交易'), 56, 400, 20, muted, 500, 'left', 370);

    const x0 = 528, x1 = 1138, y0 = 194, y1 = 395;
    // Zoom to the breakpoint if later losses would dwarf the original profit.
    const limit = points.findIndex(p => Math.round(p.x*winners) >= threshold && p.y <= -1.5);
    const shown = limit === -1 || points.at(-1).y >= -2 ? points : points.slice(0, limit+1);
    const last = shown.at(-1);
    const px = fraction => x0 + (x1-x0)*fraction/last.x;
    const floor = Math.floor(last.y * 2) / 2;
    const py = fraction => y0 + (y1-y0)*(1-fraction)/(1-floor);
    const cut = px(threshold / winners);
    const crossing = shown.find(p => Math.round(p.x*winners) === threshold);
    const cutY = py(crossing.y);
    text(t('Profit retained','剩余利润占比'), 452, 153, 22, ink, 620);
    stroke([[734,153],[766,153]],peach,4);
    text(t('Largest first','先剔除最大盈利'), 779, 154, 17, muted);
    stroke([[936,153],[968,153]],mint,3,[5,6]);
    text(t('Random average','随机剔除均值'), 981, 154, 17, muted);
    const ticks = floor === 0 ? [1, .5, 0] : floor < -5 ? [0, floor] : [1, 0, floor];
    for (const v of ticks) {
      text(percent(v), x0-14, py(v), 16, muted, 520, 'right', 78);
      stroke([[x0,py(v)],[x1,py(v)]], v === 0 ? '#c0c9eb93' : '#abb8e449', 1, v === 0 ? [] : [3,6]);
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0-2, y0-3, x1-x0+4, y1-y0+6);
    ctx.clip();
    const largest = shown.map(p => [px(p.x), py(p.y)]);
    const random = shown.map(p => [px(p.x), py(p.mean)]);
    const ribbon = ctx.createLinearGradient(0, y0, 0, y1);
    ribbon.addColorStop(0, '#9575ff6b');
    ribbon.addColorStop(1, '#9575ff18');
    ctx.fillStyle = ribbon;
    ctx.beginPath();
    for (const p of largest) ctx.lineTo(...p);
    for (let i = random.length - 1; i >= 0; i--) ctx.lineTo(...random[i]);
    ctx.fill();
    stroke(largest, peach, 4);
    stroke(random, mint, 3, [6,7]);
    ctx.restore();
    stroke([[cut,cutY],[cut,y1+6]], peach, 1.5, [3,5]);
    circle(cut, cutY, 13, '#ffaf7a31');
    circle(cut, cutY, 6.5, peach);
    if (cut > x0+63) text('0', x0, y1+27, 17, muted);
    if (cut < x1-100) text(count(Math.round(last.x*winners)), x1, y1+27, 17, muted, 500, 'right');
    text(n, cut, y1+27, 18, peach, 700, cut > x1-30 ? 'right' : 'center');
    const captionX = cut < (x0+x1)/2 ? (cut+x1-44)/2 : (x0+cut)/2;
    text(t('Winning trades omitted','剔除盈利交易笔数'), captionX, y1+27, 16, muted, 500, 'center');

    box(54, 466, 1092, 124, 23, '#ffffff12');
    stroke([[419,491],[419,565]], '#ffffff27');
    stroke([[778,491],[778,565]], '#ffffff27');
    const amount = count(k);
    text(t('Selected scenario','当前情景'), 84, 502, 18, muted);
    text(t('Skip ' + amount + (k === 1 ? ' winner' : ' winners'),'剔除 ' + amount + ' 笔盈利交易'),
      84, 549, 30, ink, 640, 'left', 306);
    text(t('Largest first','先剔除最大盈利'), 455, 502, 18, peach, 580);
    text(percent(remaining), 454, 548, 37, ink, 660, 'left', 296);
    text(t('Random average','随机剔除均值'), 815, 502, 18, mint, 580);
    text(percent(randomMean), 814, 548, 37, ink, 660, 'left', 302);

    const total = count(totalTrades);
    const closed = totalTrades === 1 ? '1 closed trade' : total + ' closed trades';
    text(t(closed + ' · Historical scenario', total+' 笔已平仓交易 · 历史情景分析'), 54, 631, 17, muted);
    text(t('100% = original profit at the selected fee rate','100% 代表当前手续费下未剔除交易时的利润'),
      1146, 631, 17, muted, 500, 'right');
    return canvas;
  }
  globalThis.TradeCard = { draw };
})();
