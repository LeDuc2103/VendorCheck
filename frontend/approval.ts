import type {Run} from './api.ts'
import type {PayableItem,PaymentReversal,PaymentTranche} from './payables.ts'
import {parseThreshold} from './costs.ts'

export const roleNames={Owner:'Chủ doanh nghiệp',Reconciler:'Nhân viên đối soát',Manager:'Trưởng phòng',Accountant:'Kế toán'}
export type WorkRole=keyof typeof roleNames
export const stateNames={Pending:'Chờ kiểm tra',Returned:'Yêu cầu điều chỉnh',Confirmed:'Đã xác nhận',
  Approved:'Đã duyệt',Paid:'Đã thanh toán',Legacy:'Phiên cũ'}
export type ApprovalState=keyof typeof stateNames
export type ApprovalEntry={state:ApprovalState,step:number,actorId:string,actorEmail:string,workRole:WorkRole,
  amount:string|null,note:string|null,reference:string|null,createdAt:string}
export type ReviewInfo={latest:boolean,events:ApprovalEntry[],basis:{expected:string|null,requested:string|null,warnings:string[]},
  payable?:PayableItem|null,payments?:PaymentTranche[],reversals?:PaymentReversal[],today?:string}

export function latestRuns<T extends Pick<Run,'vendorId'|'month'|'version'>>(runs:T[]){
  const latest=new Map<string,T>()
  for(const r of runs){
    const key=r.vendorId+'/'+r.month
    if((latest.get(key)?.version??0)<r.version) latest.set(key,r)
  }
  return [...latest.values()]
}

export function actionsFor(info:ReviewInfo,role:WorkRole,userId:string){
  const {events,latest}=info
  const state=events.at(-1)?.state??'Legacy'
  const own=events.some(e=>e.actorId===userId&&(e.state==='Pending'||e.state==='Confirmed'))
  const manager=role==='Owner'||role==='Manager'
  return {state,own,confirm:latest&&state==='Pending'&&(role==='Owner'||role==='Reconciler'),
    approve:latest&&state==='Confirmed'&&manager&&!own,
    correct:latest&&(state==='Pending'||state==='Confirmed')&&manager,
    pay:latest&&state==='Approved'&&(role==='Accountant'||role==='Owner')}
}

export function settlement(input:string,basis:ReviewInfo['basis']){
  const value=input.length<=30?parseThreshold(input):null
  const amount=value&&value>0n&&value.toString().length<=22?value.toString():null
  return {amount,explain:basis.warnings.length>0||amount!==basis.expected||basis.expected===null}
}
