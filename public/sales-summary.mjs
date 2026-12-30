import { money } from './business-lines.mjs';

const numbers = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'];

// How many months the retainer runs: the SCA's cash months, else the Engagement term. Null when neither says.
function termMonths(details) {
  const term = (details.term || '').toLowerCase().trim();
  const match = /^(\d+(?:\.\d+)?|[a-z]+)[\s-]*(months?|mos?|years?|yrs?)\b/.exec(term);
  const quantity = match && (/^\d/.test(match[1]) ? Number(match[1]) : numbers.indexOf(match[1]));
  return details.sca?.cash_months ?? (quantity > 0 ? quantity * (/^y/.test(match[2]) ? 12 : 1) : /^(annual|yearly|one-year)\b/.test(term) ? 12 : null);
}

export function contractValue(details) {
  if (details.deal_value != null) return details.deal_value;
  const months = termMonths(details) ?? 1;
  return (details.project_fee || 0) + Math.round((details.monthly || 0) * months);
}

// What a deal pays every month, and what it pays once. The two are never added together: a retainer's total depends on
// how long it runs. Without a retainer, the total contract value counts as one-time.
export const dealMoney = d => ({ monthly: d.monthly || 0, once: (d.monthly ? d.project_fee : d.deal_value ?? d.project_fee) || 0 });
export const sumMoney = deals => deals.reduce((sum, deal) => { const m = dealMoney(deal.details); return { monthly: sum.monthly + m.monthly, once: sum.once + m.once }; }, { monthly: 0, once: 0 });
// What a deal brings in during its first year, for comparing deals: the retainer for its term, at most twelve months and
// twelve when no term is set, plus one-time money.
export const firstYearValue = d => { const m = dealMoney(d); return Math.round(m.monthly * Math.min(termMonths(d) ?? 12, 12)) + m.once; };
// An amount of 0 was entered on purpose; no amount at all means nobody has priced the deal.
export const hasValue = d => [d.monthly, d.project_fee, d.deal_value].some(v => v != null);
const usd = cents => money(cents).replace(/\.00$/, '');
// "$9,000/mo", "$5,000 one-time" or both.
export const moneyText = ({ monthly, once }) => [monthly && usd(monthly) + '/mo', once && usd(once) + ' one-time'].filter(Boolean).join(' + ') || '$0';
// The same, split for a number card: the big figure, and what goes under it.
export const moneyCard = ({ monthly, once }) => monthly ? { value: usd(monthly) + '/mo', note: once ? '+ ' + usd(once) + ' one-time' : '' } : { value: usd(once), note: once ? 'one-time' : '' };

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

// Extra figures under the sales totals: what is still open (monthly and one-time) and the yearly retainer of open and lost deals.
// Open means not signed and in a stage that is neither Won nor Lost. ARR is always the monthly retainer x 12.
export function pipelineSummary(deals,openStages) {
  const live=new Set(openStages), result={open:{count:0,monthly:0,once:0,arr:0},won:{count:0},lost:{count:0,arr:0}};
  for (const deal of deals) {
    const yearly=(deal.details.monthly||0)*12;
    if (deal.signed_at || deal.stage==='signed') result.won.count++;
    else if (deal.stage==='dead') {result.lost.count++;result.lost.arr+=yearly;}
    else if (live.has(deal.stage)) {result.open.count++;const m=dealMoney(deal.details);result.open.monthly+=m.monthly;result.open.once+=m.once;result.open.arr+=yearly;}
  }
  return result;
}
