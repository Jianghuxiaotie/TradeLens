(() => {
  'use strict';
  // These companion reports are transformations of the embedded synthetic
  // ledger only. They never incorporate an imported account or private trades.
  function examples(demo) {
    const make = (id,account,strategy,initial,trades) =>
      ({id,account,strategy,initial,demo:true,data:{...demo,trades}});
    const clone = scale => demo.trades.map((row,i)=>{
      const gross = Math.round(row.gross*scale(row,i)*100)/100;
      return {...row,gross,net:Math.round((gross-row.fee+row.funding)*100)/100};
    });
    return [
      make(0,'Sandbox A','Base',25000,demo.trades),
      make(1,'Sandbox A','Capped wins',25000,clone(row=>row.gross>280?280/row.gross:1)),
      make(2,'Sandbox B','Base',18000,clone((row,i)=>i%7===0?.35:.8)),
    ];
  }

  function create(demo) {
    let reports = examples(demo);
    let active = reports[0], sequence = 0;
    function restore() {
      reports = examples(demo);
      active = reports[0];
      sequence = 0;
    }
    function add(data,initial,account,strategy) {
      const next = ++sequence;
      if (active.demo) reports = [];
      active = {id:next,account:account.trim()||'Account '+next,strategy:strategy.trim()||'Run '+next,
        initial,data,demo:false};
      reports.push(active);
    }
    function activate(id) {
      const found=reports.find(r=>r.id===id);
      if (found) active=found;
    }
    function remove(id) {
      if (reports.length<=1) return;
      reports=reports.filter(r=>r.id!==id);
      if (active.id===id) active=reports[0];
    }
    function list() {
      return reports.map(({id,account,strategy,initial,demo,data})=>({
        id,account,strategy,initial,demo,trades:data.trades,
        beforeFunding:!!data.fundingMissing,netOnly:!!data.netOnly
      }));
    }
    return {add,activate,remove,restore,list,get active(){return active;}};
  }
  globalThis.TradeReports = {create};
})();
