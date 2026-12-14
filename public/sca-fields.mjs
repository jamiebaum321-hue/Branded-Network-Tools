export const scaStatuses={draft:'Draft',sent:'Sent for signature',execution:'Execution copy',executed:'Executed'};
export const renewalOptions={none:'No automatic renewal',automatic:'Automatic renewal',mutual:'Mutual written agreement',conditional:'Conditional continuation'};
export const scaFields = [
  ['status','Document status','select',scaStatuses],
  ['effective','Effective date','date'],['cash_months','Months with a cash retainer','months'],
  ['equity_monthly','Monthly equity (USD)','money'],['services_value','Investment in services (USD)','money'],
  ['equity_instrument','Equity instrument or valuation','text'],['safe_purchase','SAFE purchase amount (USD)','money'],
  ['safe_discount','SAFE discount (%)','percent'],['renewal','Renewal','select',renewalOptions],
  ['notice','Notice period and termination rights','text'],['phases','Trial, ramp-up and continuation conditions','textarea'],
  ['attribution','Registration, qualification and attribution window','textarea'],
  ['reconciliation','Reconciliation, payment timing and post-term fees','textarea'],
  ['exclusivity','Category exclusivity and first-refusal rights','textarea'],
  ['related','Related agreements and equity documentation','textarea']
];
export const ruleLabel = r => {
  const unit={percent:'%',order:' USD per order',fixed:' USD',discretionary:'Discretionary',external:'Separate agreement'}[r.unit];
  const amount=r.rate==null?unit:String(r.rate)+unit;
  return [r.type[0].toUpperCase()+r.type.slice(1),r.period,amount,r.basis].filter(Boolean).join(' · ');
};
