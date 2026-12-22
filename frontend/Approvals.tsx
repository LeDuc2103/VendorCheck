import {useEffect,useId,useMemo,useRef,useState} from 'react'
import {Check,FileCheck2,History,RefreshCw,Undo2,Wallet} from 'lucide-react'
import {request,type Run} from './api.ts'
import type {Account} from './Auth.tsx'
import {classifyPayable,dueLabel,formatDate,payableStatusNames,paymentReferenceError,type PaymentTranche} from './payables.ts'
import {cash,monthLabel} from './pricing.ts'
import {actionsFor,latestRuns,roleNames,settlement,stateNames,type ApprovalEntry,type ApprovalState,type ReviewInfo} from './approval.ts'
import './approvals.css'

type Props={account:Account,runs:Run[],initialId:string,open:(run:Run)=>void,openPayable?:(runId:string)=>void,disabled:boolean,
  task:(work:()=>Promise<void>)=>Promise<void>,refresh:()=>Promise<void>}

export function Timeline({events}:{events:ApprovalEntry[]}){
  return <section className="approval-history"><h2><History/>Nhật ký phê duyệt</h2>
    {!events.length?<p>Phiên này được lập trước khi có nhật ký.</p>:<ol>{events.map(e=>
      <li key={e.step}><div><strong>{e.state==='Pending'?'Lập phiên đối soát':stateNames[e.state]}</strong>
        <time dateTime={e.createdAt}>{new Date(e.createdAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</time></div>
        <p>{e.actorEmail} · {roleNames[e.workRole]}</p>
        {e.amount&&<strong>{cash(e.amount)}</strong>}
        {e.reference&&<p>Chứng từ · {e.reference}</p>}
        {e.note&&<p>{e.note}</p>}
      </li>)}</ol>}
  </section>
}

export function PaymentHistory({payments}:{payments?:PaymentTranche[]}){
  if(!payments?.length) return null
  return <section className="approval-history">
    <h2><Wallet/>Các đợt thanh toán đã ghi nhận ({payments.length})</h2>
    <ol>{payments.map(p=><li key={p.sequence}>
      <div><strong>Đợt #{p.sequence}{p.kind==='Reversal'?' · Bút toán đảo Đợt #'+p.reversesSequence:''}
        {p.reversedBySequence?' (Đã đảo bởi #'+p.reversedBySequence+')':''} · Ngày {formatDate(p.paidDate)}</strong>
        <time dateTime={p.createdAt}>{new Date(p.createdAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</time></div>
      <p>{p.kind==='Reversal'?'Duyệt đảo · ':''}{p.actorEmail} · {roleNames[p.workRole]}</p>
      <strong>{cash(p.amount)}</strong>
      <p>Chứng từ · {p.reference}</p>
      {p.reversalReason?<>
        <p>Đề xuất · {p.requestedByEmail} · {p.reversalReason}</p>
        {p.reversalDecisionNote&&<p>Ghi chú duyệt · {p.reversalDecisionNote}</p>}
      </>:p.note&&<p>{p.note}</p>}
    </li>)}</ol>
  </section>
}

export function Approvals({runs,initialId,...props}:Props){
  const [selected,select]=useState(initialId)
  const [search,setSearch]=useState('')
  const [filter,setFilter]=useState('')
  const [notice,setNotice]=useState('')
  const latest=useMemo(()=>latestRuns(runs),[runs])
  const shown=latest.filter(r=>(!filter||filter===r.state)&&
    [r.code,r.vendor,monthLabel(r.month),r.month.slice(0,7)].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const run=(!filter&&!search?runs:shown).find(r=>r.runId===selected)??shown[0]
  const panel=useRef<HTMLElement>(null)
  const jump=useRef(initialId)
  useEffect(()=>{
    if(jump.current&&jump.current===run?.runId&&panel.current){
      if(window.matchMedia('(max-width:920px)').matches){
        panel.current.focus({preventScroll:true})
        panel.current.scrollIntoView({block:'start'})
      }
      jump.current=''
    }
  },[run])
  function choose(id:string){
    if(id&&id===run?.runId)panel.current?.scrollIntoView({block:'nearest'})
    else jump.current=id
    select(id);setNotice('')
  }
  function saved(state:ApprovalState){
    if(!run)return
    select(run.runId);setFilter('')
    setNotice(run.vendor+' · '+monthLabel(run.month)+' · #'+run.version+' · '+stateNames[state])
  }
  return <section className="approvals">
    <div className="line"><div><h1>Phê duyệt và thanh toán</h1>
      <p>{roleNames[props.account.workRole]} · Chỉ xử lý phiên mới nhất của mỗi kỳ.</p></div>
      <button disabled={props.disabled} onClick={()=>{setNotice('');void props.task(props.refresh)}}><RefreshCw/>Tải lại</button>
    </div>
    {notice&&<p className="approval-notice" role="status">{notice}</p>}
    {!runs.length?<article>Chưa có kỳ đối soát. Khi lưu hai bảng, phiên mới sẽ xuất hiện tại đây.</article>:
    <div className="approval-layout">
      <article className="approval-list">
        <h2>Kỳ đối soát <b>{shown.length}</b></h2>
        <input type="search" aria-label="Tìm nhà thầu hoặc kỳ" placeholder="Nhà thầu hoặc tháng/năm" value={search}
          disabled={props.disabled} onChange={e=>{setSearch(e.target.value);choose('')}}/>
        <select aria-label="Lọc tình trạng phê duyệt" value={filter} disabled={props.disabled} onChange={e=>{setFilter(e.target.value);choose('')}}>
          <option value="">Tất cả trạng thái</option>
          {Object.entries(stateNames).map(([key,label])=><option value={key} key={key}>{label}</option>)}
        </select>
        <div className="queue">
          {shown.map(r=><button key={r.runId} disabled={props.disabled} aria-current={r.runId===run?.runId?'true':undefined}
            onClick={()=>choose(r.runId)}>
            <strong>{r.code} · {r.vendor}</strong><span>{monthLabel(r.month)} · Phiên #{r.version}</span>
            <span className={'phase '+r.state}>
              {r.state==='Approved'&&r.payablePaid&&BigInt(r.payablePaid)>0n?'Thanh toán một phần':stateNames[r.state]}
            </span>
          </button>)}
          {!shown.length&&<p>Không có kỳ phù hợp.</p>}
        </div>
      </article>
      {run&&<ReviewPanel key={run.runId} ref={panel} run={run} saved={saved} {...props}/>}
    </div>}
  </section>
}

type PanelProps=Omit<Props,'runs'|'initialId'>&{run:Run,saved:(state:ApprovalState)=>void}

function ReviewPanel({ref,...props}:PanelProps&{ref:React.Ref<HTMLElement>}){
  const {run,open,disabled}=props
  const [info,setInfo]=useState<ReviewInfo>()
  const [error,setError]=useState('')
  const [revision,reload]=useState(0)
  const route='reconciliations/'+run.runId+'/approval'
  useEffect(()=>{
    let active=true
    setInfo(undefined);setError('')
    request<ReviewInfo>(route).then(data=>{if(active)setInfo(data)}).catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[route,run,revision])
  return <article ref={ref} tabIndex={-1} className="approval-panel">
    <div className="line"><div><small>{monthLabel(run.month)} · PHIÊN #{run.version}</small>
      <h2>{run.code} · {run.vendor}</h2></div>
      <button disabled={disabled} onClick={()=>open(run)}><FileCheck2/>Xem đối soát</button></div>
    {error?<aside role="alert">{error}</aside>:info?<DecisionPanel {...props} info={info} route={route} onSaved={()=>reload(n=>n+1)}/>:
      <p role="status">Đang tải thông tin phê duyệt…</p>}
  </article>
}

function DecisionPanel({account,disabled,task,refresh,run,info,route,saved,onSaved,openPayable}:PanelProps&{info:ReviewInfo,route:string,onSaved:()=>void}){
  const {basis,events,latest,payable,payments,today}=info
  const last=events.at(-1)
  const choices=actionsFor(info,account.workRole,account.userId)
  const {state,own,approve,correct,pay}=choices
  const [input,setInput]=useState(basis.expected??'')
  const [note,setNote]=useState('')
  const [reference,setReference]=useState('')
  const referenceErrorId=useId()
  const referenceError=paymentReferenceError(reference,payments??[])
  const hasPendingReversal=!!payable?.hasPendingReversal
  const [dueDate,setDueDate]=useState('')
  const {amount,explain}=settlement(input,basis)
  const actionable=choices.confirm||approve||correct||pay
  const enough=note.trim().length>=5
  const payableView=payable&&today?classifyPayable(payable,today):null
  const remainingText=payable?.remainingAmount??last?.amount

  function send(action:'confirm'|'return'|'approve'|'pay'){
    const title=run.vendor+' · '+monthLabel(run.month)+' · #'+run.version
    if(action==='approve'){
      const deadline=dueDate?'Hạn thanh toán ngày '+formatDate(dueDate)+'.':
        'Chưa đặt hạn thanh toán. Kỳ này sẽ không được nhắc qua email cho đến khi bổ sung hạn trong Công nợ.'
      if(!window.confirm(deadline+'\n\nDuyệt '+cash(last?.amount)+' và khóa kỳ '+title+'?'))return
    }
    if(action==='pay'&&!window.confirm('Xác nhận đã thanh toán đủ '+(payable&&BigInt(payable.paidAmount)>0n?'phần còn lại ':'')+cash(remainingText)+' cho '+title+' theo chứng từ '+reference.trim()+'?'))return
    void task(async()=>{
      const result=await request<{state:ApprovalState}>(route,{action,from:state,note:note.trim()||undefined,
        amount:action==='confirm'?amount:undefined,reference:action==='pay'?reference.trim():undefined,
        expectedSequence:action==='pay'?(payable?.ledgerCount??payable?.paymentCount):undefined,
        dueDate:action==='approve'?(dueDate||undefined):undefined})
      saved(result.state)
      try{await refresh()}catch(error){onSaved();throw error}
    })
  }

  return <>
    <div className="approval-state" role="status"><span className={'phase '+state}>
      {payable&&payable.status==='Partial'?'Thanh toán một phần':stateNames[state]}
    </span>
      {!latest?'Phiên đã được thay thế. Chỉ dùng để tra cứu.':
        state==='Legacy'?'Cần lập phiên mới để xác định người lập.':
        state==='Returned'?'Lập phiên mới sau khi điều chỉnh hai bảng.':
        hasPendingReversal?'Kỳ đang chờ duyệt đảo. Tạm khóa ghi nhận thanh toán và tất toán.':
        state==='Paid'?'Đã khóa kỳ và ghi nhận trả đủ.':
        state==='Approved'?(payable?.status==='Partial'
          ?'Đã thanh toán một phần ('+cash(payable.paidAmount)+' / '+cash(payable.totalAmount)+'). Có thể trả tiếp ở mục Công nợ hoặc tất toán ngay.'
          :'Kỳ đã khóa. Chờ kế toán ghi nhận thanh toán từng phần hoặc trả đủ.'):
        state==='Confirmed'?(own?'Người lập hoặc xác nhận không được tự duyệt.':'Duyệt sẽ khóa kỳ này và tạo khoản công nợ phải trả.'):
        'Chờ nhân viên đối soát xác nhận số tiền.'}
    </div>
    <div className="approval-money">
      <div><span>Nhà thầu đề nghị</span><strong>{cash(basis.requested)}</strong></div>
      <div><span>Theo hợp đồng</span><strong>{cash(basis.expected)}</strong></div>
      <div><span>{state==='Paid'?'Đã thanh toán':state==='Approved'?'Đã duyệt':'Số chốt'}</span><strong>{cash(last?.amount)}</strong></div>
    </div>
    {payable&&<div className="approval-money" style={{marginTop:-8}}>
      <div><span>Đã thanh toán ({payable.paymentCount} đợt)</span><strong>{cash(payable.paidAmount)}</strong></div>
      <div><span>Còn phải trả</span><strong>{cash(payable.remainingAmount)}</strong></div>
      <div>
        <span>Hạn thanh toán · {payableStatusNames[payable.status]}</span>
        <strong>{formatDate(payable.dueDate)}{payableView?' · '+dueLabel(payableView):''}</strong>
      </div>
    </div>}
    {payable&&openPayable&&<div className="buttons" style={{marginBottom:12}}>
      <button type="button" disabled={disabled} onClick={()=>openPayable(run.runId)}>
        <Wallet/>{hasPendingReversal?'Xem yêu cầu đảo trong Công nợ':payable.status==='Paid'?'Xem chi tiết công nợ & đợt trả':'Quản lý hạn trả / Thanh toán từng phần'}
      </button>
    </div>}
    {basis.warnings.length>0&&<ul className="approval-warnings">{basis.warnings.map(w=><li key={w}>{w}</li>)}</ul>}
    {actionable&&<fieldset className="decision" disabled={disabled||hasPendingReversal}>
      {choices.confirm&&<label>Số chốt thanh toán (đồng)
        <input value={input} onChange={e=>setInput(e.target.value)} inputMode="numeric" maxLength={30} placeholder="Nhập số đồng nguyên dương"/>
        <span>{amount?cash(amount):'Nhập số tiền lớn hơn 0, tối đa 22 chữ số.'}</span></label>}
      {approve&&<label>Hạn thanh toán (tùy chọn)
        <input type="date" value={dueDate} min="2000-01-01" max="9998-12-31" onChange={e=>setDueDate(e.target.value)}/>
        {dueDate?<span>Có thể cập nhật hạn sau tại mục Công nợ.</span>:
          <span className="deadline-warning">Chưa đặt hạn nên kỳ này chưa có trong email nhắc hạn. Có thể bổ sung sau tại mục Công nợ.</span>}</label>}
      {pay&&<label>Mã chứng từ thanh toán đủ {payable&&BigInt(payable.paidAmount)>0n?'phần còn lại ('+cash(payable.remainingAmount)+')':''}
        <input value={reference} maxLength={80} aria-invalid={!!referenceError} aria-describedby={referenceError?referenceErrorId:undefined}
          onChange={e=>setReference(e.target.value)} placeholder="Ví dụ PC-001"/>
        {referenceError?<span id={referenceErrorId} className="field-error" role="alert">{referenceError}</span>:
          <span>Để trả từng phần, mở mục Công nợ.</span>}</label>}
      <label>{choices.confirm&&explain?'Giải trình bắt buộc khi xác nhận':'Ghi chú'}
        <input maxLength={300} value={note} placeholder={correct?'Cần ít nhất 5 ký tự khi trả về':'Nhập ghi chú'} onChange={e=>setNote(e.target.value)}/>
        {(correct||choices.confirm&&explain)&&<span>Cần ít nhất 5 ký tự {correct&&choices.confirm&&explain?'khi trả về hoặc xác nhận':correct?'khi trả về':'để giải trình'}.</span>}
      </label>
      <div className="buttons">
        {correct&&<button type="button" disabled={!enough} onClick={()=>send('return')}><Undo2/>Yêu cầu điều chỉnh</button>}
        {choices.confirm&&<button type="button" className="primary" disabled={!amount||explain&&!enough} onClick={()=>send('confirm')}><Check/>Xác nhận số chốt</button>}
        {approve&&<button type="button" className="primary" onClick={()=>send('approve')}><Check/>Duyệt và khóa kỳ</button>}
        {pay&&<button type="button" className="primary" disabled={!payable||hasPendingReversal||!reference.trim()||!!referenceError} onClick={()=>send('pay')}><Check/>
          {payable&&BigInt(payable.paidAmount)>0n?'Tất toán phần còn lại ('+cash(payable.remainingAmount)+')':'Ghi nhận đã thanh toán'}
        </button>}
      </div>
    </fieldset>}
    <PaymentHistory payments={payments}/>
    <Timeline events={events}/>
  </>
}
