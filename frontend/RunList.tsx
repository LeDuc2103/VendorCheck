import {stateNames} from './approval.ts'
import {useState} from 'react'
import {ArrowRightLeft} from 'lucide-react'
import {VersionCompare,type Access} from './VersionCompare.tsx'
import {type Run} from './api.ts'

export function RunList({runs,open,approval,...access}:Access&{runs:Run[],open:(r:Run)=>void,approval?:(id:string)=>void}){
  const [start,setStart]=useState<Run>()
  const {disabled}=access
  if(!runs.length) return <p className="empty">Chưa có kỳ đối soát nào được lưu.</p>
  const groupKey=(r:Run)=>r.vendorId+'/'+r.month
  const groups=new Map<string,Run[]>()
  for(const run of runs){
    const key=groupKey(run)
    if(!groups.has(key))groups.set(key,[])
    groups.get(key)!.push(run)
  }
  const versions=start&&groups.get(groupKey(start))
  if(start&&versions&&versions.length>1&&versions.some(r=>r.runId===start.runId))
    return <VersionCompare {...access} runs={versions.sort((a,b)=>a.version-b.version)} start={start} back={()=>setStart(undefined)}/>
  return <>
    <p className="run-hint"><ArrowRightLeft/>Chọn So sánh ở kỳ có từ hai phiên bản của cùng nhà thầu.</p>
    <div className="scroll" tabIndex={0} role="region" aria-label="Các phiên theo nhà thầu"><table className="history-table"><thead><tr>
    {['Nhà thầu','Kỳ','Phiên bản','Phê duyệt','Khớp','Cần kiểm tra','Chênh ròng (đ)','Thao tác'].map(t=><th key={t}>{t}</th>)}
  </tr></thead><tbody>{runs.map(r=><tr key={r.runId}>
    <td>{r.code} · {r.vendor}</td><td data-label="Kỳ">{r.month.slice(0,7)}</td><td data-label="Phiên bản">#{r.version}</td>
    <td data-label="Phê duyệt">{approval?<button className="link" disabled={disabled} onClick={()=>approval(r.runId)}>
      {r.state==='Approved'&&r.payablePaid&&BigInt(r.payablePaid)>0n?'Thanh toán một phần':stateNames[r.state]}
    </button>:(r.state==='Approved'&&r.payablePaid&&BigInt(r.payablePaid)>0n?'Thanh toán một phần':stateNames[r.state])}</td><td data-label="Khớp">{r.matched}</td>
    <td data-label="Cần kiểm tra">{r.changed+r.duplicate+r.missingFactory+r.missingVendor}</td>
    <td data-label="Chênh ròng (đ)">{r.net?BigInt(r.net).toLocaleString('vi-VN'):'—'}</td>
    <td><div className="run-actions">
      <button className="link" disabled={disabled} onClick={()=>open(r)}>Xem chi tiết</button>
      {groups.get(groupKey(r))!.length>1&&<button className="run-compare" disabled={disabled}
        onClick={()=>setStart(r)}><ArrowRightLeft/>So sánh</button>}
    </div></td>
  </tr>)}</tbody></table></div>
  </>
}
