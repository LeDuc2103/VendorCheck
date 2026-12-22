import {useMemo,useState} from 'react'
import {ArrowRight,CalendarClock,CalendarDays,CalendarPlus,CheckCheck,ChevronLeft,ChevronRight,ClipboardCheck,
  ClipboardList,Clock3,FileInput,FilePenLine,Files,RefreshCw,RotateCcw,Wallet,type LucideIcon} from 'lucide-react'
import type {WorkRole,ApprovalState} from './approval.ts'
import {stateNames} from './approval.ts'
import type {Catalog} from './api.ts'
import {formatDate} from './payables.ts'
import {monthLabel,cash} from './pricing.ts'
import {overview,queueNames,shortcuts,type Queue} from './overview.ts'

const metrics:Record<Queue,[LucideIcon,string]>={
  priority:[ClipboardList,'mint'],all:[Files,'mint'],open:[Wallet,'mint'],approve:[ClipboardCheck,'blue'],
  verify:[ClipboardList,'mint'],waiting:[Clock3,'blue'],returned:[FilePenLine,'coral'],reversal:[RotateCcw,'amber'],
  overdue:[CalendarClock,'coral'],soon:[CalendarDays,'blue'],undated:[CalendarPlus,'amber']
}
const colors:Record<ApprovalState,string>={Pending:'#f2b34b',Returned:'#dc675b',Confirmed:'#4977ce',
  Approved:'#107b89',Paid:'#20b294',Legacy:'#98aabc'}
const size=6
type Props={catalog:Catalog,role:WorkRole,disabled:boolean,refresh:()=>void,upload?:()=>void,
  approve:(id:string)=>void,payable:(id:string)=>void,history:()=>void}
export function Overview({catalog,role,disabled,refresh,upload,approve,payable,history}:Props){
  const today=catalog.today??new Date(Date.now()+7*3600000).toISOString().slice(0,10)
  const {latest,rows,outstanding,count}=useMemo(()=>overview(catalog.runs,role,today),[catalog.runs,role,today])
  const [filter,setFilter]=useState<Queue>('priority')
  const [page,setPage]=useState(0)
  const shown=rows.filter(row=>row.tags.includes(filter))
  const pages=Math.ceil(shown.length/size)
  const active=Math.min(page,Math.max(0,pages-1))
  const groups=(Object.keys(colors) as ApprovalState[]).map(key=>({key,n:latest.filter(r=>r.state===key).length})).filter(g=>g.n)
  let end=0
  const ring=groups.map(({key,n})=>{
    const start=end
    end+=n*100/latest.length
    return colors[key]+' '+start+'% '+end+'%'
  }).join(',')
  const choose=(key:Queue)=>{setFilter(key);setPage(0)}
  const filters=(Object.keys(queueNames) as Queue[]).filter(k=>k==='all'||k==='priority'||count(k)||shortcuts[role].includes(k)||k===filter)
  const date=new Date(today+'T00:00:00+07:00').toLocaleDateString('vi-VN',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Ho_Chi_Minh'})
  return <section className="home" aria-labelledby="home-title">
    <div className="home-heading">
      <div><h1 id="home-title">Tổng quan công việc</h1><p>{date}</p></div>
      <div className="buttons">
        <button disabled={disabled} onClick={refresh}><RefreshCw/>Tải lại</button>
        {upload?<button className="primary" onClick={upload} disabled={disabled}><FileInput/>Đối soát mới</button>:
          role==='Accountant'?<button className="primary" onClick={()=>payable('')} disabled={disabled}><Wallet/>Mở công nợ</button>:
          <button className="primary" onClick={()=>approve('')} disabled={disabled}><ClipboardCheck/>Mở phê duyệt</button>}
      </div>
    </div>
    <div className="home-metrics">
      {shortcuts[role].map(key=>{
        const [Icon,tone]=metrics[key]
        return <button key={key} disabled={disabled} aria-pressed={filter===key}
          onClick={()=>choose(filter===key?'priority':key)}>
          <span className={'home-icon '+tone}><Icon/></span><span>{queueNames[key]}</span>
          <strong>{count(key)}</strong><ChevronRight/>
        </button>
      })}
    </div>
    <div className="home-columns">
      <article className="work-list">
        <div className="card-head"><h2>Danh sách công việc <b>{shown.length}</b></h2>
          <select aria-label="Lọc công việc" value={filter} onChange={e=>choose(e.target.value as Queue)}>
            {filters.map(key=><option key={key} value={key}>{queueNames[key]}</option>)}
          </select>
        </div>
        {shown.slice(active*size,active*size+size).map(({run,focus,destination,reason,remaining})=>{
          const money=destination==='payable'
          return <button type="button" key={run.runId} className="work-row" disabled={disabled}
            onClick={()=>money?payable(run.runId):approve(run.runId)}>
            <span className="row-company"><strong>{run.vendor}</strong><span>{run.code} · {monthLabel(run.month)} · Phiên #{run.version}</span></span>
            <span className={'row-state '+(focus??'')}>{reason}</span>
            {money&&<span className="row-money"><strong>{cash(remaining.toString())}</strong>
              {run.dueDate&&<span>Hạn {formatDate(run.dueDate)}</span>}</span>}
            <ChevronRight aria-hidden="true"/>
          </button>
        })}
        {!shown.length&&<div className="home-empty">
          <span className="home-icon mint">{latest.length?<CheckCheck/>:<Files/>}</span>
          <h3>{!latest.length?'Chưa có kỳ đối soát':filter==='priority'?'Đã xử lý hết việc ưu tiên':'Không có kỳ phù hợp'}</h3>
          <p>{!latest.length?(upload?'Mở Đối soát mới để nhập bảng công và bảng kê của nhà thầu.':'Các kỳ sẽ xuất hiện sau khi nhân viên lưu đối soát.'):
            'Chọn tất cả các kỳ để xem tiến độ từng nhà thầu.'}</p>
          {!!latest.length&&<button className="link" onClick={()=>choose('all')}>Xem tất cả các kỳ <ArrowRight/></button>}
        </div>}
        {pages>1&&<div className="queue-pages">
          <button aria-label="Trang trước" disabled={active===0} onClick={()=>setPage(active-1)}><ChevronLeft/></button>
          <span>{active+1} / {pages}</span>
          <button aria-label="Trang sau" disabled={active+1===pages} onClick={()=>setPage(active+1)}><ChevronRight/></button>
        </div>}
      </article>
      <div className="home-summary">
        {role!=='Reconciler'&&<button className="balance" disabled={disabled} onClick={()=>payable('')}>
          <span><Wallet/> Tổng còn phải trả</span><strong>{cash(outstanding.toString())}</strong>
          <span>{count('open')} kỳ còn dư <ArrowRight/></span>
        </button>}
        <article className="progress-card"><h2>Tiến độ đối soát</h2><p>Phiên mới nhất của từng kỳ</p>
          <div className="phase-plot">
            <div className="phase-ring" style={{background:groups.length>1?'conic-gradient('+ring+')':groups.length?colors[groups[0].key]:'#e7eef3'}}>
              <div><strong>{latest.length}</strong><span>Kỳ</span></div>
            </div>
            {groups.length?<ul>{groups.map(g=><li key={g.key}><i style={{background:colors[g.key]}}/>
              {stateNames[g.key]}<strong>{g.n}</strong></li>)}</ul>:<p>Chưa có dữ liệu để thống kê.</p>}
          </div>
          <button className="link" disabled={disabled} onClick={history}>Xem lịch sử <ArrowRight/></button>
        </article>
      </div>
    </div>
  </section>
}
