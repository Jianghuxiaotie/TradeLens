(() => {
  'use strict';

  // Compare cash differences relative to the components, including sub-cent P&L.
  function difference(a,b) {
    const tolerance = Number.EPSILON * 64 * Math.max(Math.abs(a),Math.abs(b));
    return Math.abs(a-b)<=tolerance ? 0 : a-b;
  }

  // Positive states count consecutive executed losses. Negative states count
  // opportunities left to skip. An external miss leaves the loss count intact.
  function step(state,pnl,n,k) {
    if (state<0) return state+1;
    if (pnl>=0) return 0;
    return state+1===n ? -k : state+1;
  }

  function replay(trades,n,k,trigger='net',miss=-1) {
    const take=[],states=[0];
    let total=0, state=0, kept=0, saved=0, missed=0;
    for(let i=0;i<trades.length;i++){
      const trade=trades[i];
      const execute=state>=0 && i!==miss;
      take.push(execute);
      if(execute){total+=trade.net;kept++;}
      else if(trade.net<0) saved-=trade.net;
      else missed+=trade.net;
      if(i!==miss || state<0) state=step(state,trade[trigger],n,k);
      states.push(state);
    }
    return {take,states,total,kept,saved,missed};
  }

  function analyze(trades,n,k) {
    if(!Number.isInteger(n)||!Number.isInteger(k)||n<1||k<1||n>4||k>5) throw new RangeError('Expected 1–4 losses and a pause of 1–5 trades.');
    if(!Array.isArray(trades)||!trades.length||trades.some(t=>!Number.isFinite(t.net)||!Number.isFinite(t.gross))) throw new TypeError('Expected trades with net and gross P&L.');
    const base=replay(trades,n,k);
    const gross=replay(trades,n,k,'gross');
    // Work backward once, storing the difference vs. the regular path for each
    // possible state at the next trade. This also handles long alternating runs.
    let delta=new Float64Array(k+n), flips=new Int32Array(k+n);
    let scratch=delta.slice(),counts=flips.slice();
    const effects=Array(trades.length).fill(null);
    for(let i=trades.length-1;i>=0;i--){
      const pnl=trades[i].net, take=base.take[i];
      if(take){
        const unchanged=base.states[i]+k;
        const downstream=delta[unchanged];
        effects[i]={direct:-pnl,downstream,delta:difference(downstream,pnl),changed:flips[unchanged]};
      }
      for(let state=-k;state<n;state++){
        const next=step(state,pnl,n,k)+k;
        const sign=Number(state>=0)-Number(take);
        scratch[state+k]=sign*pnl+delta[next];
        counts[state+k]=Math.abs(sign)+flips[next];
      }
      [delta,scratch]=[scratch,delta];
      [flips,counts]=[counts,flips];
    }
    return {base,gross,effects};
  }

  // Move the whole executed/skipped mask around the same ledger. These masks
  // are retrospective comparisons only. They cannot act as trading signals.
  function controls(trades,base) {
    const size=trades.length;
    function measure(offset) {
      let value=0,peak=0,depth=0;
      for(let j=0;j<size;j++){
        if(offset===null||base.take[(j+offset)%size]) value+=trades[j].net;
        peak=Math.max(peak,value);
        depth=Math.max(depth,peak-value);
      }
      return {value,depth};
    }
    const {value:total,depth}=measure(null);
    const baseDepth=measure(0).depth;
    let betterBoth=0;
    const shifted=[];
    if (base.kept!==size) {
      const limit=Math.min(size-1,Math.max(1,Math.floor(6000000/size)));
      for(let i=1;i<=limit;i++){
        const offset=Math.floor(i*size/(limit+1));
        const {value,depth:shiftDepth}=measure(offset);
        if(difference(value,base.total)>0 && difference(shiftDepth,baseDepth)<0)betterBoth++;
        shifted.push(value);
      }
      shifted.sort((x,y)=>x-y);
    }
    return {total,uniform:total*(base.kept/size),shifted,baseDepth,depth,betterBoth};
  }

  function candidates(effects) {
    const all=[],changed=[],flip=[];
    let strongest=0;
    effects.forEach((e,i)=>{
      if (!e) return;
      all.push(i);
      if (e.changed) changed.push(i);
      if (e.direct*e.delta<0) flip.push(i);
      if (difference(Math.abs(e.downstream),Math.abs(effects[strongest].downstream))>0) strongest=i;
    });
    return {all,changed,flip,strongest};
  }

  function compareCosts(trades,base,gross) {
    const indices=[];
    let lossesChanged=0, decisionsChanged=0;
    trades.forEach(({net,gross:before},i)=>{
      const flip=(net<0)!==(before<0);
      const different=base.take[i]!==gross.take[i];
      if (flip) lossesChanged++;
      if (different) decisionsChanged++;
      if (different || flip || base.states[i]!==gross.states[i]) indices.push(i);
    });
    return {indices,lossesChanged,decisionsChanged};
  }

  // Retain the original pause boundaries, even when a pause crosses quarters.
  function attribution(trades,base) {
    const periods=new Map();
    let best=null, segment=null, events=0, benefits=0;
    for (let i=0;i<trades.length;i++) {
      const {net,time}=trades[i];
      const date=new Date(time);
      const quarter=date.getUTCFullYear()+' Q'+(1+Math.floor(date.getUTCMonth()/3));
      if (!periods.has(quarter)) periods.set(quarter,{quarter,skipped:0,saved:0,missed:0});
      if (base.take[i]) continue;
      const row=periods.get(quarter);
      row.skipped++;
      if (net<0) row.saved-=net;
      else row.missed+=net;

      if (!segment) segment={start:i,saved:0,missed:0};
      if (net<0) segment.saved-=net;
      else segment.missed+=net;
      if (i+1===trades.length || base.take[i+1]) {
        events++;
        const impact=difference(segment.saved,segment.missed);
        if (impact>0) {
          benefits++;
          if (!best || difference(impact,best.impact)>0) best={start:segment.start,end:i,impact};
        }
        segment=null;
      }
    }
    return {events,benefits,best,quarters:[...periods.values()]};
  }

  const api={replay,analyze,controls,candidates,compareCosts,attribution,difference};
  if (typeof module==='object' && module.exports) module.exports=api;
  else globalThis.TradeReplay=api;
})();
