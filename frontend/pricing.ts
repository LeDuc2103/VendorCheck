import type {Contract,ContractLine,Review} from './api.ts'
import {extraFields,fields,rateKeys,type Entry,type Result} from './check.ts'

export const rateNames=['Giờ thường','Tăng ca','Ngày lễ','Phụ cấp đêm']
export const cash=(value?:string|number|null)=>value==null?'—':BigInt(value).toLocaleString('vi-VN')+' đ'
export const monthLabel=(s:string)=>s.slice(5,7)+'/'+s.slice(0,4)
export function effective(contracts:Contract[]=[],vendorId:string,month:string){
  return contracts.find(c=>!c.isArchived&&c.vendorId===vendorId&&c.startMonth<=month+'-01'&&month+'-01'<=c.endMonth)
}
export function templateHeaders(supplier:boolean){
  return [...fields,...extraFields.slice(0,supplier?6:2)]
}
export function rateLabel(c:Contract){
  return rateKeys.map((k,i)=>rateNames[i]+' '+cash(c[k])).join(' · ')
}
export function hoursForRate(r:Entry){return [r.hours,r.ot,r.holiday??0,r.night??0]}
function issues(line:ContractLine,factory:Entry,supplier:Entry){
  const labels=[]
  const declared=hoursForRate(supplier)
  if(hoursForRate(factory).some((v,i)=>v!==declared[i]))labels.push('Giờ kê khác bảng công')
  if(line.wrongRates.length)labels.push('Sai đơn giá · '+line.wrongRates.join(', '))
  if(line.delta==null)labels.push('Thiếu tiền đề nghị')
  else if(BigInt(line.delta)!==0n)labels.push(BigInt(line.delta)>0n?'Đề nghị cao hơn':'Đề nghị thấp hơn')
  if(line.missingRates.length)labels.push('Thiếu đơn giá · '+line.missingRates.join(', '))
  return labels
}
export function reviewedRows(rows:Result[],review:Review){
  const lines=new Map(review.lines.map(l=>[l.id,l]))
  return rows.flatMap(r=>{
    const line=lines.get(r.id)
    return line&&r.x&&r.y?[{line,factory:r.x,supplier:r.y,flags:issues(line,r.x,r.y)}]:[]
  })
}
