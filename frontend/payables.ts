import type {WorkRole} from './approval.ts'
import {parseThreshold} from './costs.ts'

export type PayableStatus='Unpaid'|'Partial'|'Paid'
export type DueState='overdue'|'dueSoon'|'onTrack'|'noDueDate'|'settled'
export type PayableFilter='all'|'open'|'overdue'|'dueSoon'|'partial'|'unpaid'|'noDueDate'|'pendingReversal'|'paid'
export type PaymentKind='Payment'|'Reversal'
export type ReversalStatus='Pending'|'Approved'|'Rejected'|'Cancelled'

export type PayableItem={
  runId:string
  vendorId:string
  vendor:string
  code:string
  vendorArchived:boolean
  month:string
  version:number
  totalAmount:string
  paidAmount:string
  remainingAmount:string
  paymentCount:number
  ledgerCount?:number
  reversalCount?:number
  hasPendingReversal?:boolean
  dueDate:string|null
  dueDateNote?:string|null
  dueDateByEmail?:string|null
  dueDateUpdatedAt?:string|null
  approvedAt:string
  paidAt:string|null
  lastPaidDate:string|null
  status:PayableStatus
}

export type PaymentTranche={
  runId:string
  sequence:number
  kind?:PaymentKind
  reversesSequence?:number|null
  reversedBySequence?:number|null
  amount:string
  paidDate:string
  reference:string
  note:string|null
  actorId:string
  actorEmail:string
  workRole:WorkRole
  createdAt:string
  requestedByEmail?:string|null
  requestedByRole?:WorkRole|null
  reversalReason?:string|null
  reversalDecisionNote?:string|null
}

export type PaymentReversal={
  reversalId:string
  runId:string
  targetSequence:number
  amount:string
  targetReference:string
  status:ReversalStatus
  reason:string
  requestedById:string
  requestedByEmail:string
  requestedByRole:WorkRole
  createdAt:string
  resolvedById:string|null
  resolvedByEmail:string|null
  resolvedByRole:WorkRole|null
  decisionNote:string|null
  reversalSequence:number|null
  resolvedAt:string|null
  originalActorId:string
}

export type PayablesResponse={today:string,items:PayableItem[],payments?:PaymentTranche[],reversals?:PaymentReversal[]}
export type PayableDetailResponse={today:string,item:PayableItem,payments:PaymentTranche[],reversals?:PaymentReversal[]}

export type PayableView={
  item:PayableItem
  total:bigint
  paid:bigint
  remaining:bigint
  progress:number
  dueState:DueState
  daysOverdue:number
  daysUntilDue:number|null
  paidLateDays:number
}

export type VendorPayableSummary={
  vendorId:string
  code:string
  vendor:string
  vendorArchived:boolean
  periodCount:number
  openCount:number
  overdueCount:number
  totalAmount:bigint
  paidAmount:bigint
  remainingAmount:bigint
  overdueAmount:bigint
  nearestDueDate:string|null
}

export type PayableTotals={
  totalPayable:bigint
  totalPaid:bigint
  totalRemaining:bigint
  totalOverdue:bigint
  totalDueSoon:bigint
  count:number
  openCount:number
  overdueCount:number
  dueSoonCount:number
  partialCount:number
  unpaidCount:number
  noDueDateCount:number
  settledCount:number
  pendingReversalCount:number
}

export const payableStatusNames:Record<PayableStatus,string>={
  Unpaid:'Chưa thanh toán',
  Partial:'Thanh toán một phần',
  Paid:'Đã thanh toán'
}

export const reversalStatusNames:Record<ReversalStatus,string>={
  Pending:'Chờ duyệt đảo',
  Approved:'Đã duyệt đảo',
  Rejected:'Từ chối đảo',
  Cancelled:'Đã rút lại'
}

export const payableFilterNames:Record<PayableFilter,string>={
  all:'Tất cả kỳ công nợ',
  open:'Còn phải trả',
  overdue:'Quá hạn thanh toán',
  dueSoon:'Sắp đến hạn (≤ 7 ngày)',
  partial:'Thanh toán một phần',
  unpaid:'Chưa thanh toán',
  noDueDate:'Chưa đặt hạn',
  pendingReversal:'Chờ duyệt đảo',
  paid:'Đã tất toán'
}

export function formatDate(iso?:string|null){
  return iso?iso.slice(0,10).split('-').reverse().join('/'):'—'
}

function utcDay(iso:string){
  const [y,m,d]=iso.slice(0,10).split('-').map(Number)
  return Date.UTC(y,m-1,d)
}

export function daysBetween(fromIso:string,toIso:string){
  return Math.round((utcDay(toIso)-utcDay(fromIso))/86400000)
}

export function classifyPayable(item:PayableItem,today:string):PayableView{
  const total=BigInt(item.totalAmount)
  const paid=BigInt(item.paidAmount)
  const remaining=BigInt(item.remainingAmount)
  let progress=0
  if(total>0n){
    if(paid>=total) progress=100
    else if(paid>0n) progress=Math.min(99,Math.max(1,Number((paid*100n)/total)))
  }
  if(remaining<=0n){
    const paidLateDays=item.dueDate&&item.lastPaidDate&&item.lastPaidDate>item.dueDate
      ?daysBetween(item.dueDate,item.lastPaidDate):0
    return {item,total,paid,remaining:0n,progress:100,dueState:'settled',daysOverdue:0,daysUntilDue:null,paidLateDays}
  }
  if(!item.dueDate){
    return {item,total,paid,remaining,progress,dueState:'noDueDate',daysOverdue:0,daysUntilDue:null,paidLateDays:0}
  }
  const diff=daysBetween(today,item.dueDate)
  if(diff<0){
    return {item,total,paid,remaining,progress,dueState:'overdue',daysOverdue:-diff,daysUntilDue:diff,paidLateDays:0}
  }
  if(diff<=7){
    return {item,total,paid,remaining,progress,dueState:'dueSoon',daysOverdue:0,daysUntilDue:diff,paidLateDays:0}
  }
  return {item,total,paid,remaining,progress,dueState:'onTrack',daysOverdue:0,daysUntilDue:diff,paidLateDays:0}
}

export function dueLabel(view:PayableView){
  if(view.dueState==='overdue') return 'Quá hạn '+view.daysOverdue+' ngày'
  if(view.dueState==='dueSoon') return view.daysUntilDue===0?'Đến hạn hôm nay':'Còn '+view.daysUntilDue+' ngày'
  if(view.dueState==='onTrack') return 'Còn '+view.daysUntilDue+' ngày'
  if(view.dueState==='noDueDate') return 'Chưa đặt hạn'
  return view.paidLateDays>0?'Đã tất toán (trễ '+view.paidLateDays+' ngày)':'Đã tất toán'
}

const dueRank:Record<DueState,number>={overdue:0,dueSoon:1,onTrack:2,noDueDate:3,settled:4}

export function sortPayables(views:PayableView[]){
  return [...views].sort((a,b)=>{
    const rank=dueRank[a.dueState]-dueRank[b.dueState]
    if(rank!==0) return rank
    if(a.dueState==='overdue' && b.dueState==='overdue' && a.daysOverdue!==b.daysOverdue)
      return b.daysOverdue-a.daysOverdue
    if((a.dueState==='dueSoon'||a.dueState==='onTrack') && a.daysUntilDue!==null && b.daysUntilDue!==null && a.daysUntilDue!==b.daysUntilDue)
      return a.daysUntilDue-b.daysUntilDue
    if(a.item.month!==b.item.month) return b.item.month.localeCompare(a.item.month)
    const code=a.item.code.localeCompare(b.item.code,'vi')
    return code!==0?code:b.item.version-a.item.version
  })
}

export function analyzePayables(items:PayableItem[],today:string){
  const views=sortPayables(items.map(item=>classifyPayable(item,today)))
  const totals:PayableTotals={
    totalPayable:0n,totalPaid:0n,totalRemaining:0n,totalOverdue:0n,totalDueSoon:0n,
    count:views.length,openCount:0,overdueCount:0,dueSoonCount:0,partialCount:0,
    unpaidCount:0,noDueDateCount:0,settledCount:0,pendingReversalCount:0
  }
  const vendorMap=new Map<string,VendorPayableSummary>()
  for(const view of views){
    const {item,total,paid,remaining,dueState}=view
    if(item.hasPendingReversal) totals.pendingReversalCount++
    totals.totalPayable+=total
    totals.totalPaid+=paid
    totals.totalRemaining+=remaining
    if(remaining>0n){
      totals.openCount++
      if(item.status==='Partial') totals.partialCount++
      else totals.unpaidCount++
      if(dueState==='overdue'){
        totals.overdueCount++
        totals.totalOverdue+=remaining
      }else if(dueState==='dueSoon'){
        totals.dueSoonCount++
        totals.totalDueSoon+=remaining
      }else if(dueState==='noDueDate'){
        totals.noDueDateCount++
      }
    }else{
      totals.settledCount++
    }
    let summary=vendorMap.get(item.vendorId)
    if(!summary){
      summary={
        vendorId:item.vendorId,code:item.code,vendor:item.vendor,vendorArchived:item.vendorArchived,
        periodCount:0,openCount:0,overdueCount:0,totalAmount:0n,paidAmount:0n,remainingAmount:0n,
        overdueAmount:0n,nearestDueDate:null
      }
      vendorMap.set(item.vendorId,summary)
    }
    summary.periodCount++
    summary.totalAmount+=total
    summary.paidAmount+=paid
    summary.remainingAmount+=remaining
    if(remaining>0n){
      summary.openCount++
      if(dueState==='overdue'){
        summary.overdueCount++
        summary.overdueAmount+=remaining
      }
      if(item.dueDate && (!summary.nearestDueDate || item.dueDate<summary.nearestDueDate)){
        summary.nearestDueDate=item.dueDate
      }
    }
  }
  const byVendor=[...vendorMap.values()].sort((a,b)=>{
    if(a.overdueAmount!==b.overdueAmount) return a.overdueAmount>b.overdueAmount?-1:1
    if(a.remainingAmount!==b.remainingAmount) return a.remainingAmount>b.remainingAmount?-1:1
    return a.code.localeCompare(b.code,'vi')
  })
  return {views,totals,byVendor}
}

export function filterPayables(views:PayableView[],filter:PayableFilter,vendorId:string,search:string){
  const q=search.trim().toLowerCase()
  return views.filter(v=>{
    if(vendorId && v.item.vendorId!==vendorId) return false
    if(filter==='open' && v.remaining<=0n) return false
    if(filter==='overdue' && v.dueState!=='overdue') return false
    if(filter==='dueSoon' && v.dueState!=='dueSoon') return false
    if(filter==='partial' && v.item.status!=='Partial') return false
    if(filter==='unpaid' && v.item.status!=='Unpaid') return false
    if(filter==='noDueDate' && v.dueState!=='noDueDate') return false
    if(filter==='pendingReversal' && !v.item.hasPendingReversal) return false
    if(filter==='paid' && v.remaining>0n) return false
    if(!q) return true
    const period=v.item.month.slice(5,7)+'/'+v.item.month.slice(0,4)
    return [v.item.code,v.item.vendor,period,v.item.month.slice(0,7)].join(' ').toLowerCase().includes(q)
  })
}

export function selectedPayable(filtered:PayableView[],selectedId:string):PayableView|undefined{
  return selectedId?filtered.find(v=>v.item.runId===selectedId):filtered[0]
}

export function paymentReferenceError(
  input:string,
  payments:Pick<PaymentTranche,'reference'|'sequence'|'kind'|'reversedBySequence'>[]
){
  const key=input.trim().normalize().toUpperCase()
  if(!key)return null
  const used=payments.find(p=>p.kind!=='Reversal' && !p.reversedBySequence && p.reference.trim().normalize().toUpperCase()===key)
  return used?'Mã chứng từ đã dùng ở đợt #'+used.sequence+' của khoản công nợ này. Hãy kiểm tra lại lịch sử thanh toán.':null
}

export function canApproveReversal(
  reversal:Pick<PaymentReversal,'status'|'requestedById'|'originalActorId'>,
  workRole:WorkRole,
  userId:string
){
  return reversal.status==='Pending'
    && (workRole==='Owner'||workRole==='Manager')
    && userId!==reversal.requestedById
    && userId!==reversal.originalActorId
}

export function parsePaymentAmount(input:string,remaining:bigint):{amount:string|null,error:string|null}{
  const trimmed=input.trim()
  if(!trimmed) return {amount:null,error:'Nhập số tiền thanh toán.'}
  if(trimmed.length>30) return {amount:null,error:'Số tiền vượt quá độ dài cho phép.'}
  const value=parseThreshold(trimmed)
  if(value===null || value<=0n || value.toString().length>22)
    return {amount:null,error:'Nhập số đồng nguyên dương, ví dụ 500.000.'}
  if(value>remaining)
    return {amount:null,error:'Số tiền vượt quá số dư còn phải trả ('+remaining.toLocaleString('vi-VN')+' đ).'}
  return {amount:value.toString(),error:null}
}
