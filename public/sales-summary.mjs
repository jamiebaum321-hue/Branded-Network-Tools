const numbers = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'];

export function contractValue(details) {
  if (details.deal_value != null) return details.deal_value;
  const term = (details.term || '').toLowerCase().trim();
  const match = /^(\d+(?:\.\d+)?|[a-z]+)[\s-]*(months?|mos?|years?|yrs?)\b/.exec(term);
  const quantity = match && (/^\d/.test(match[1]) ? Number(match[1]) : numbers.indexOf(match[1]));
  const months = details.sca?.cash_months ?? (quantity > 0 ? quantity * (/^y/.test(match[2]) ? 12 : 1) : /^(annual|yearly|one-year)\b/.test(term) ? 12 : 1);
  return (details.project_fee || 0) + Math.round((details.monthly || 0) * months);
}

function cashRetainerActive(deal,today) {
  const months=deal.details.sca?.cash_months;
  if(months==null) return true;
  if(!months) return false;
  const start=deal.details.sca?.effective || deal.signed_at?.slice(0,10);
  if(!start) return true;
  const end=new Date(start+'T12:00:00Z'),day=end.getUTCDate();
  end.setUTCDate(1);end.setUTCMonth(end.getUTCMonth()+months);
  const last=new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth()+1,0)).getUTCDate();
  end.setUTCDate(Math.min(day,last));
  return today>=start && today<end.toISOString().slice(0,10);
}
export function salesSummary(deals,today=new Date().toISOString().slice(0,10)) {
  let won=0, lost=0, mrr=0;
  for (const deal of deals) {
    if (deal.signed_at || deal.stage==='signed') {
      won += contractValue(deal.details);
      if (deal.stage!=='complete' && cashRetainerActive(deal,today)) mrr += deal.details.monthly || 0;
    } else if (deal.stage==='dead') lost += contractValue(deal.details);
  }
  return {won,lost,mrr,arr:mrr*12};
}

// Revenue is total contract value. ARR is twelve times the monthly retainer.
// Open deals sit in a live sales stage; won counts only retainers that are still active.
export function pipelineSummary(deals,openStages,today=new Date().toISOString().slice(0,10)) {
  const live=new Set(openStages),base=salesSummary(deals,today);
  const totals={revenue:{pipeline:0,won:base.won,lost:base.lost},arr:{pipeline:0,won:base.arr,lost:0},mrr:base.mrr,count:{pipeline:0,won:0,lost:0}};
  for (const deal of deals) {
    const yearly=(deal.details.monthly||0)*12;
    if (deal.signed_at || deal.stage==='signed') totals.count.won++;
    else if (deal.stage==='dead') {totals.arr.lost+=yearly;totals.count.lost++;}
    else if (live.has(deal.stage)) {totals.revenue.pipeline+=contractValue(deal.details);totals.arr.pipeline+=yearly;totals.count.pipeline++;}
  }
  return totals;
}
