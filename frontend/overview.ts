import {latestRuns,stateNames,type WorkRole} from './approval.ts'
import type {Run} from './api.ts'

export type Queue='priority'|'verify'|'returned'|'approve'|'waiting'|'reversal'|'open'|'overdue'|'soon'|'undated'|'all'
export const queueNames:Record<Queue,string>={
  priority:'Việc ưu tiên',verify:'Chờ kiểm tra',returned:'Cần điều chỉnh',approve:'Chờ bạn duyệt',
  waiting:'Đang chờ duyệt',reversal:'Chờ duyệt đảo',open:'Còn phải trả',overdue:'Đã quá hạn',
  soon:'Đến hạn trong 7 ngày',undated:'Chưa đặt hạn',all:'Tất cả các kỳ'
}
export const shortcuts:Record<WorkRole,Queue[]>={
  Owner:['verify','approve','overdue','undated'],
  Reconciler:['verify','returned','waiting','all'],
  Manager:['approve','reversal','overdue','undated'],
  Accountant:['open','overdue','soon','undated']
}

export function overview(runs:Run[],role:WorkRole,today:string){
  const limit=new Date(Date.parse(today)+7*86400000).toISOString().slice(0,10)
  const finance=role!=='Reconciler'
  const prepare=role==='Owner'||role==='Reconciler'
  const review=role==='Owner'||role==='Manager'
  const latest=latestRuns(runs).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))
  const rows=latest.map(run=>{
    const remaining=BigInt(run.payableTotal??0)-BigInt(run.payablePaid??0)
    const open=finance&&run.state==='Approved'&&remaining>0n
    const tags:Queue[]=['all']
    if(prepare&&run.state==='Returned')tags.push('returned')
    if(prepare&&run.state==='Pending')tags.push('verify')
    if(run.state==='Confirmed'){
      tags.push('waiting')
      if(review&&run.preparedByMe===false)tags.push('approve')
    }
    if(finance&&run.hasPendingReversal)tags.push('reversal')
    if(open){
      tags.push('open')
      if(!run.dueDate)tags.push('undated')
      else if(run.dueDate<today)tags.push('overdue')
      else if(run.dueDate<=limit)tags.push('soon')
    }
    const order:Queue[]=['reversal','overdue','returned','approve','undated','soon','verify','open']
    const focus=order.find(key=>tags.includes(key))
    if(focus)tags.push('priority')
    const reason=focus==='soon'&&run.dueDate===today?'Đến hạn hôm nay':
      focus?queueNames[focus]:run.state==='Confirmed'?queueNames.waiting:stateNames[run.state]
    return {run,tags,remaining,reason,focus,priority:focus?order.indexOf(focus):order.length,
      destination:finance&&(open||run.hasPendingReversal)?'payable':'approval'}
  })
  rows.sort((a,b)=>a.priority-b.priority||(a.run.dueDate??'').localeCompare(b.run.dueDate??''))
  const count=(tag:Queue)=>rows.filter(row=>row.tags.includes(tag)).length
  const outstanding=rows.reduce((sum,row)=>row.tags.includes('open')?sum+row.remaining:sum,0n)
  return {rows,count,outstanding,latest}
}
