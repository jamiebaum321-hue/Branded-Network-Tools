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

// Extra figures under the sales totals: what is still open, and what was lost, in contract value and yearly retainer.
// Open means not signed and in a stage that is neither Won nor Lost. ARR is always the monthly retainer x 12.
export function pipelineSummary(deals,openStages) {
  const live=new Set(openStages), result={open:{count:0,value:0,arr:0},won:{count:0},lost:{count:0,arr:0}};
  for (const deal of deals) {
    const yearly=(deal.details.monthly||0)*12;
    if (deal.signed_at || deal.stage==='signed') result.won.count++;
    else if (deal.stage==='dead') {result.lost.count++;result.lost.arr+=yearly;}
    else if (live.has(deal.stage)) {result.open.count++;result.open.value+=contractValue(deal.details);result.open.arr+=yearly;}
  }
  return result;
}
