import {fromHistory,type Run,type SavedRow} from './api.ts'
import {extraFields,rateKeys,summarize,type Entry,type Result} from './check.ts'

export type VersionPair={before:Run,after:Run}
export type VersionRows={before:SavedRow[],after:SavedRow[]}
export const sources=['Bảng công','Bảng kê']
export const changeNames=['Điều chỉnh','Thêm mã','Bỏ mã']

// Compare a multiset, not Excel row positions. A duplicate must not be paired by chance.
function sameRows(a:Entry[],b:Entry[]){
  if(a.length!==b.length)return false
  if(!a.length)return true
  const keys=(rows:Entry[])=>rows.map(r=>[r.hours,r.ot,r.amount,r.holiday??0,r.night??0,...rateKeys.map(k=>r[k])].join('/')).sort()
  const other=keys(b)
  return keys(a).every((key,i)=>key===other[i])
}

export function delta(a?:number|null,b?:number|null){
  return a==null||b==null?null:b-a
}

function side(before:Entry[]=[],after:Entry[]=[]){
  if(sameRows(before,after))return null
  const duplicate=before.length>1 || after.length>1
  const old=before.length===1?before[0]:undefined
  const next=after.length===1?after[0]:undefined
  const fields=[]
  if(old&&next){
    if(old.hours!==next.hours)fields.push('Giờ thường')
    if(old.ot!==next.ot)fields.push('Tăng ca')
    if((old.holiday??0)!==(next.holiday??0))fields.push(extraFields[0])
    if((old.night??0)!==(next.night??0))fields.push(extraFields[1])
    rateKeys.forEach((key,i)=>{if((old[key]??null)!==(next[key]??null)) fields.push(extraFields[i+2])})
    if(old.amount!==next.amount)fields.push('Tiền')
  }
  const label=duplicate?'Trùng mã · '+before.length+' → '+after.length+' dòng':
    !old?'Thêm dòng':!next?'Bỏ dòng':fields.join(', ')
  const hours=old&&next?(Math.round(next.hours*100)-Math.round(old.hours*100))/100:null
  const ot=old&&next?(Math.round(next.ot*100)-Math.round(old.ot*100))/100:null
  return {label,old,next,before,after,hours,ot,amount:delta(old?.amount,next?.amount)}
}
export type SideChange=NonNullable<ReturnType<typeof side>>
export type Change={
  id:string,kind:number,before?:Result,after?:Result,
  sides:(SideChange|null)[],net:number|null
}
export function compareVersions(pair:VersionPair,rows:VersionRows){
  const {before,after}=pair
  if(before.vendorId!==after.vendorId || before.month!==after.month ||
    before.version>=after.version || before.runId===after.runId)
    throw Error('Chọn hai phiên khác nhau theo thứ tự trước và sau của cùng nhà thầu, cùng tháng.')
  const previous=fromHistory(rows.before),current=fromHistory(rows.after)
  const left=new Map(previous.map(r=>[r.id,r])),right=new Map(current.map(r=>[r.id,r]))
  const ids=new Set([...left.keys(),...right.keys()])
  const changes:Change[]=[]
  const counts=[0,0],kinds=[0,0,0]
  let entered=0,exited=0
  for(const id of ids){
    const a=left.get(id),b=right.get(id)
    const sides=[side(a?.a,b?.a),side(a?.b,b?.b)]
    if(!sides[0]&&!sides[1])continue
    if(sides[0])counts[0]++
    if(sides[1])counts[1]++
    if(a?.delta==null && b?.delta!=null)entered++
    if(a?.delta!=null && b?.delta==null)exited++
    const kind=!a?1:!b?2:0
    kinds[kind]++
    changes.push({id,before:a,after:b,kind,sides,net:delta(a?.delta,b?.delta)})
  }
  const from=summarize(previous),to=summarize(current)
  const net=from.paired&&to.paired?to.net-from.net:null
  return {pair,changes,counts,kinds,unchanged:ids.size-changes.length,from,to,net,entered,exited}
}
export type VersionDiff=ReturnType<typeof compareVersions>
