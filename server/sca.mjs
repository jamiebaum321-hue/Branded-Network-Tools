import { choice, int, list, num, object, str, validate } from './validation.mjs';
import { scaFields } from '../public/sca-fields.mjs';
import { feeTypes, rateUnits } from '../public/solution-model.mjs';
import { AppError } from './store.mjs';

const fields={};
for(const [id,,type,options] of scaFields) {
  fields[id]=type==='select'?choice(...Object.keys(options)):type==='money'?int(0,100000000000000):
    type==='months'?int(0,1200):type==='percent'?num(0,100):str(type==='date'?10:type==='textarea'?3000:500,0);
}
const rule=object({type:choice(...Object.keys(feeTypes)),unit:choice(...Object.keys(rateUnits)),rate:num(0,1000000000),
  period:str(150,0),basis:str(600,0)},['type','unit']);
export const scaSchema=object({...fields,rules:list(rule,60)},[]);
export function checkSca(sca) {
  validate(scaSchema,sca);
  for (const rule of sca.rules || []) {
    if (['percent','order','fixed'].includes(rule.unit) && rule.rate==null) throw new AppError(400,'Enter an amount for each numeric fee.');
    if (rule.unit==='percent' && rule.rate>100) throw new AppError(400,'Percentages must be between 0 and 100.');
    if (['external','discretionary'].includes(rule.unit) && rule.rate!=null) throw new AppError(400,'Leave the amount blank for discretionary fees and separate agreements.');
  }
}
