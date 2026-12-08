import { btn, field, h, select } from './ui.mjs';
import { feeTypes, rateUnits } from './solution-model.mjs';
import { scaFields, ruleLabel } from './sca-fields.mjs';
import { money } from './business-lines.mjs';

const choices=values=>Object.entries(values).map(([id,name])=>({id,name}));
const selectRule=(label,key,values,current)=>select(label,key,choices(values),current);
export function feeRow(rule={}) {
  return `<fieldset class="sca-fee-row"><legend>Fee rule</legend><div class="form-grid">`+
    selectRule('Fee type','rule_type',feeTypes,rule.type||'referral')+
    field('Year or fee period','rule_period',rule.period,{max:150,placeholder:'Year 1 or months 1–24'})+
    selectRule('Rate type','rule_unit',rateUnits,rule.unit||'percent')+
    `<label class="field"><span>Rate</span><input name="rule_rate" type="number" step="any" min="0" value="${h(rule.rate??'')}"></label></div>`+
    field('Basis and conditions','rule_basis',rule.basis,{max:600,placeholder:'Net revenue, fulfilled orders, or a separate agreement'})+
    btn('Remove rule',{action:'sca-remove-rule',kind:'quiet'})+'</fieldset>';
}
export function scaEditor(details) {
  const sca=details.sca||{};
  const controls=scaFields.map(([key,label,type,options])=>{
    const name='sca_'+key,value=sca[key]??'';
    if(type==='select') return select(label,name,choices(options),value,'Unspecified');
    if(['money','months','percent'].includes(type)) return `<label class="field"><span>${h(label)}</span><input name="${name}" type="number" min="0" step="${type==='months'?'1':'0.01'}" ${type==='percent'?'max="100"':''} value="${value===''?'':h(type==='money'?value/100:value)}"></label>`;
    return field(label,name,value,{type,max:type==='textarea'?3000:500});
  }).join('');
  return '<details class="ws-fold"><summary>SCA terms and fee schedule</summary><div class="form-grid">'+controls+
    '</div><h3>Referral, assist and success fees</h3><div class="sca-fees">'+(sca.rules||[]).map(feeRow).join('')+'</div>'+
    btn('Add fee rule',{action:'sca-add-rule',glyph:'plus'})+'</details>';
}
export function readSca(form) {
  const sca={};
  for(const [key,,type] of scaFields) {
    const value=form.elements['sca_'+key]?.value.trim();
    if(!value) continue;
    sca[key]=type==='money'?Math.round(Number(value)*100):['months','percent'].includes(type)?Number(value):value;
  }
  sca.rules=[...form.querySelectorAll('.sca-fee-row')].map(row=>{
    const get=k=>row.querySelector('[name="rule_'+k+'"]').value.trim();
    return {type:get('type'),unit:get('unit'),period:get('period'),basis:get('basis'),...(get('rate')!==''?{rate:Number(get('rate'))}:{})};
  });
  return sca;
}
export function scaSummary(details) {
  const sca=details.sca||{};
  const facts=scaFields.filter(([key])=>sca[key]!=null && sca[key]!=='').map(([key,label,type,options])=>{
    const value=sca[key];
    return `<div><dt>${h(label)}</dt><dd class="multiline">${h(options?.[value]??(type==='money'?money(value):type==='percent'?value+'%':value))}</dd></div>`;
  });
  return (facts.length?'<dl class="deal-facts">'+facts.join('')+'</dl>':'')+
    (sca.rules?.length?'<h3>Fee schedule</h3><ul class="sca-rule-list">'+sca.rules.map(r=>'<li>'+h(ruleLabel(r))+'</li>').join('')+'</ul>':'');
}
