(() => {
  'use strict';
  const purple = '#664bf5', red = '#ef5774', green = '#16b78b';
  const palette = [purple, '#30baa0', '#5795fa', '#ffb355', '#aab2c6'];
  const num = value => +value.toFixed(2);
  const line = points => 'M' + points.map(p => num(p[0])+','+num(p[1])).join(' L');
  const gradient = (id, color, strength) => `<defs>
    <linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">
      <stop stop-color="${color}" stop-opacity="${strength}"/>
      <stop offset="1" stop-color="${color}" stop-opacity="0.01"/>
    </linearGradient></defs>`;
  const label = (x,y,s,anchor='middle') => `<text x="${x}" y="${y}" text-anchor="${anchor}">${s}</text>`;
  const rule = (left,right,y) => `<path d="M${left} ${y}H${right}" stroke="#e4e7f0" stroke-dasharray="4 4"/>`;

  function spark(values, n) {
    if (values.length < 2) return '';
    const reduced = samples(values, 36);
    const low = Math.min(...reduced), high = Math.max(...reduced);
    const d = line(reduced.map((v, i) => [i * 100 / (reduced.length-1), 33 - 30 * (v-low)/(high-low || 1)]));
    const color = [purple, green, '#418af4', red][n];
    return `<svg class="spark" viewBox="-2 0 104 43" aria-hidden="true">
      ${gradient('s'+n,color,.21)}<path fill="url(#s${n})" d="${d}V43H0Z"/>
      <path d="${d}" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`;
  }
  function samples(items, count) {
    if (items.length <= count) return items;
    return Array.from({length:count}, (_,i) => items[Math.round(i * (items.length-1)/(count-1))]);
  }

  // Keep each pixel bucket's extrema in time order so sharp losses remain visible.
  function envelope(points, width) {
    if (points.length <= 4 * width) return points;
    const kept = [];
    for (let i = 0; i < points.length;) {
      const start = i;
      let min = i, max = i;
      while (i < points.length && Math.floor(points[start][0]) === Math.floor(points[i][0])) {
        if (points[i][1] < points[min][1]) min = i;
        if (points[i][1] > points[max][1]) max = i;
        i++;
      }
      for (const index of new Set([start, Math.min(min,max), Math.max(min,max), i-1])) kept.push(points[index]);
    }
    return kept;
  }

  function scale(min, max, ticks) {
    const step = (max-min)/ticks;
    const unit = 10 ** Math.floor(Math.log10(step));
    const inc = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(v => v * unit >= step) * unit;
    const bottom = Math.floor(min / inc);
    const count = Math.ceil(max / inc) - bottom;
    return { low:bottom*inc, span:count*inc, count };
  }

  function history(el, curve, initial, dd, fmt) {
    const [w,h] = fmt.print ? [415,190] : [el.clientWidth,el.clientHeight];
    if (w < 100 || h < 60) return;
    const color = dd ? red : purple;
    const first = curve[0].time, last = curve.at(-1).time;
    const data = [{time:first,balance:initial,drawdown:0}, ...curve];
    const amounts = data.map(p => dd ? -p.drawdown : p.balance);
    let low = amounts[0], high = low;
    for (const v of amounts) { low = Math.min(low,v); high = Math.max(high,v); }
    if (low === high) {
      if (dd) low = -.01;
      else { low -= initial * .02; high += initial * .02; }
    }
    const grid = scale(low,high,5);
    const tag = v => dd ? fmt.axisPct(v,grid.span) : fmt.axisMoney(v,grid.span);
    const labels = Array.from({length:grid.count+1}, (_,i) => tag(grid.low + i * grid.span / grid.count));
    const l = 12 + Math.max(...labels.map(s => s.length)) * 7, r = w - 16, top = 11, b = h - 31;
    const y = v => b - (b-top)*(v-grid.low)/grid.span;
    const x = i => l + (r-l)*(last === first ? i / curve.length :
      (i === 0 ? 0 : .005 + .995 * (data[i].time - first)/(last-first)));
    const pts = amounts.map((v,i) => [x(i),y(v)]);
    const path = line(envelope(pts, w));
    let content = gradient('area',color,.21);
    labels.forEach((s,i) => {
      const pos = b - (b-top)*i/grid.count;
      content += rule(l,r,pos) + label(l-12,pos+4,s,'end');
    });
    const steps = last === first ? 0 : Math.max(1, Math.min(6, Math.floor((r-l)/86)));
    const stamps = new Set();
    for (let i = 0; i <= steps; i++) {
      const t = i/(steps || 1);
      const s = fmt.tick(first + (last-first)*t, last-first);
      if (stamps.has(s)) continue;
      stamps.add(s);
      content += label(l + (r-l)*t,h-4,s,i === 0 ? 'start' : i === steps ? 'end' : 'middle');
    }
    const base = dd ? y(0) : b;
    if (!dd) content += `<path d="M${l} ${y(initial)}H${r}" stroke="#929db5" stroke-dasharray="5 5" stroke-width="1.2"/>`;
    content += `<path d="${path}V${base}H${l}Z" fill="url(#area)"/>
      <path d="${path}" stroke="${color}" stroke-width="2.55" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="${r}" cy="${pts.at(-1)[1]}" r="8" fill="${color}" opacity=".15"/>
      <circle cx="${r}" cy="${pts.at(-1)[1]}" r="5" fill="${color}" stroke="white" stroke-width="2"/>
      <g id="cursor" visibility="hidden"><path stroke="${color}" opacity=".55" stroke-dasharray="4 4"/>
        <circle r="5" fill="${color}" stroke="#fff" stroke-width="2"/></g>`;
    el.innerHTML = `<svg width="100%" height="100%" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${content}</svg>`;
    const marker = el.querySelector('#cursor');
    el.onpointermove = event => {
      const mx = event.clientX - el.getBoundingClientRect().left;
      let a = 0, z = pts.length-1;
      while (a < z) {
        const mid = Math.floor((a+z)/2);
        if (pts[mid][0] < mx) a = mid+1;
        else z = mid;
      }
      const i = a && mx-pts[a-1][0] < pts[a][0]-mx ? a-1 : a;
      const [px,py] = pts[i];
      marker.setAttribute('visibility','visible');
      marker.firstChild.setAttribute('d',`M${px} ${top}V${b}`);
      marker.lastElementChild.setAttribute('cx',px);
      marker.lastElementChild.setAttribute('cy',py);
      fmt.tooltip(event,fmt.point(data[i],i));
    };
    el.onpointerleave = () => { marker.setAttribute('visibility','hidden'); fmt.hide(); };
  }

  function ring(groups, total, title, percent) {
    let start = 0;
    const slices = groups.map(({count}, i) => {
      const len = count / total * 100;
      const gap = groups.length === 1 ? 0 : Math.min(.58,len/4);
      const arc = `<circle r="74" cx="90" cy="90" stroke="${palette[i]}" fill="none" stroke-width="22"
        pathLength="100" stroke-dasharray="${len-gap} ${100-len+gap}" stroke-dashoffset="${-start-gap/2}" />`;
      start += len;
      return arc;
    });
    return `<div class="distribution"><div class="donut"><svg viewBox="0 0 180 180" aria-hidden="true"><g transform="rotate(-90,90,90)">${slices.join('')}</g></svg>
      <div><strong>${total.toLocaleString('en-US')}</strong><small>${title}</small></div></div>
      <div class="keys">${groups.map(({symbol,count},i) => `<div><i style="background:${palette[i]}"></i><b>${symbol}</b><span>${count}</span><strong>${percent(count/total)}</strong></div>`).join('')}</div></div>`;
  }

  function monthly(el, trades, fmt) {
    const [w,h] = fmt.print ? [415,155] : [el.clientWidth,el.clientHeight];
    if (w < 100 || h < 60) return;
    const months = new Map();
    for (const t of trades) {
      const key = new Date(t.time).toISOString().slice(0,7);
      months.set(key,(months.get(key) || 0) + t.net);
    }
    const entries = [...months];
    // Preserve monthly totals at all viewport widths. Thin labels on small screens.
    const batch = Math.ceil(entries.length / 24);
    el.parentElement.querySelector('h2').textContent = fmt.monthlyTitle(batch);
    const bars = [];
    for (let i = 0; i < entries.length; i+=batch) {
      const part = entries.slice(i,i+batch);
      bars.push({from:part[0][0],to:part.at(-1)[0],sum:part.reduce((a,e)=>a+e[1],0)});
    }
    const vals = bars.map(t=>t.sum);
    const min = Math.min(...vals,0), max = Math.max(...vals,0);
    const grid = scale(min,max || (min ? 0 : 1),4);
    const l = 62, b = h-30, r = w-2;
    const y = v => b - (b-9)*(v-grid.low)/grid.span;
    let svg = '';
    for (let i=0;i<=grid.count;i++) {
      const v = grid.low + i * grid.span/grid.count;
      svg += rule(l,r,y(v)) + label(l-12,y(v)+4,fmt.axisMoney(v,grid.span),'end');
    }
    const stride = (r-l)/bars.length, width = Math.min(stride*.55,44);
    const every = Math.ceil((entries.length>12?49:32)/stride);
    bars.forEach(({from,to,sum},i) => {
      const x = l + stride*(i+.5);
      const tip = (from===to ? from : from+' – '+to)+' · '+fmt.signed(sum);
      svg += `<rect x="${x-width/2}" y="${Math.min(y(0),y(sum))}" width="${width}" height="${Math.abs(y(0)-y(sum))}" fill="${sum >= 0 ? green : red}" rx="3"/>` +
        (i % every === 0 ? label(x,h-6,fmt.month(from,to,entries.length)) : '') +
        `<rect data-tip="${tip}" x="${x-stride/2}" y="0" width="${stride}" height="${b}" fill="transparent"/>`;
    });
    el.innerHTML = `<svg width="100%" height="100%" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${svg}</svg>`;
  }
  globalThis.TradeCharts = { spark, history, ring, monthly };
})();
