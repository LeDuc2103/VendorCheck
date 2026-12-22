import {useEffect,useId,useMemo,useRef,useState,type FormEvent} from 'react'
import {AlertTriangle,CalendarClock,Check,ChevronDown,Download,FileCheck2,History,Mail,Receipt,RefreshCw,RotateCcw,Wallet,X} from 'lucide-react'
import {request} from './api.ts'
import {AdminContact} from './AdminContact.tsx'
import type {Account} from './Auth.tsx'
import {roleNames} from './approval.ts'
import type {RunRef} from './costs.ts'
import {
  analyzePayables,canApproveReversal,dueLabel,filterPayables,formatDate,parsePaymentAmount,paymentReferenceError,selectedPayable,
  payableFilterNames,payableStatusNames,reversalStatusNames,
  type PayableDetailResponse,type PayableFilter,type PayableItem,type PayablesResponse,type PayableView,type PaymentReversal,type PaymentTranche
} from './payables.ts'
import {cash,monthLabel} from './pricing.ts'
import './payables.css'

type Props={
  account?:Account
  adminPath?:string
  companyName?:string
  userId?:string
  initialRunId?:string
  disabled:boolean
  task:(work:()=>Promise<void>)=>Promise<void>|void
  refreshCatalog?:()=>Promise<void>
  openRun?:(run:RunRef)=>void
  openApproval?:(runId:string)=>void
}

function addDays(iso:string,days:number){
  const [y,m,d]=iso.slice(0,10).split('-').map(Number)
  return new Date(Date.UTC(y,m-1,d+days)).toISOString().slice(0,10)
}

function money(value:bigint){
  return value.toLocaleString('vi-VN')+' đ'
}

function shareAmount(remaining:bigint,percent:number){
  if(remaining<=1n) return remaining.toString()
  const part=(remaining*BigInt(percent))/100n
  return (part>0n?part:1n).toString()
}

type ReminderPreferences={
  enabled:boolean,configured:boolean,local:boolean,today:string,
  summary:{overdue:number,dueToday:number,upcoming:number,count:number},
  attemptDay:string|null,status:'Sending'|'Sent'|'Failed'|null,sentAt:string|null
}

function ReminderSettings({account,disabled,revision,task}:{
  account:Account,disabled:boolean,revision:number,task:Props['task']
}){
  // Bind settings and feedback to one reload. A late GET must not undo a newer toggle on screen.
  const [result,setResult]=useState<{revision:number,state?:ReminderPreferences,message?:string}>()
  const current=result?.revision===revision?result:undefined
  const state=current?.state
  const [open,setOpen]=useState(false)
  const panelId=useId()
  const route='payables/reminders'
  useEffect(()=>{
    let active=true
    request<ReminderPreferences>(route).then(state=>{if(active)setResult({revision,state})})
      .catch(()=>{if(active)setResult({revision})})
    return ()=>{active=false}
  },[revision,account.userId])

  function toggle(){
    if(!state||disabled)return
    setResult({revision,state})
    void task(async()=>{
      const user=await request<Account>('auth/me')
      if(user.userId!==account.userId)throw Error('Tài khoản đã thay đổi. Hãy tải lại trang.')
      try{
        const next=await request<ReminderPreferences>(route,{enabled:!state.enabled})
        setResult({revision,state:next,message:next.enabled?'Đã bật nhắc hạn cho email đăng nhập của bạn.':'Đã tắt nhắc hạn qua email.'})
      }catch{
        // The server may have committed the change before the response was lost.
        setResult({revision,message:'Chưa xác nhận được thay đổi. Bấm Tải lại để kiểm tra cài đặt nhắc hạn.'})
      }
    })
  }

  return <article className="reminder-settings">
    <button type="button" className="reminder-heading" aria-expanded={open} aria-controls={panelId}
      onClick={()=>setOpen(!open)}>
      <Mail aria-hidden="true"/><strong>Nhắc hạn qua email</strong>
      {state&&<span className={'pay-badge '+(state.enabled?'settled':'Unpaid')}>{state.enabled?'Đang bật':'Đang tắt'}</span>}
      <ChevronDown aria-hidden="true"/>
    </button>
    {current&&!state&&<p role="alert">{current.message??'Chưa tải được cài đặt nhắc hạn. Bấm Tải lại để thử lại.'}</p>}
    <div id={panelId} hidden={!open}>
      {!current&&<p role="status">Đang tải cài đặt…</p>}
      {state&&<>
        <p>Nhận tối đa một email mỗi ngày vào khoảng 8 giờ sáng (giờ Việt Nam) tại <strong>{account.email}</strong>.
          Thư chỉ nêu số kỳ còn phải trả theo từng nhóm hạn.</p>
        {state.local&&<p>Trên máy này, hãy để VendorCheck chạy trong khung 8–9 giờ sáng để gửi nhắc hạn.</p>}
        <div className="reminder-summary">
          <strong>Dự kiến ngày {formatDate(state.today)}</strong>
          {state.summary.count>0?<><span>Quá hạn <b>{state.summary.overdue}</b></span>
            <span>Hôm nay <b>{state.summary.dueToday}</b></span>
            <span>7 ngày tới <b>{state.summary.upcoming}</b></span></>
            :<span>Chưa có kỳ cần nhắc nên hệ thống sẽ không gửi thư.</span>}
        </div>
        {state.sentAt&&<p>Lần gửi thành công gần nhất · {new Date(state.sentAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</p>}
        {state.status==='Failed'&&<p role="alert">Có lỗi khi gửi thư ngày {formatDate(state.attemptDay)}. Hệ thống sẽ kiểm tra lại vào ngày tiếp theo.</p>}
        {state.status==='Sending'&&<p>Chưa xác nhận được kết quả gửi ngày {formatDate(state.attemptDay)}. Hệ thống sẽ tránh gửi lặp trong ngày.</p>}
        {!state.configured&&<p role="alert">Chưa thể gửi nhắc hạn. <AdminContact/> để kiểm tra kênh email và lịch gửi.</p>}
        <div className="buttons">
          <button type="button" className={state.enabled?'':'primary'} disabled={disabled||(!state.enabled&&!state.configured)}
            onClick={toggle}>{state.enabled?'Tắt nhắc hạn':'Bật nhắc hạn'}</button>
          {current.message&&<span role="status">{current.message}</span>}
        </div>
      </>}
    </div>
  </article>
}

export function Payables({account,adminPath,companyName,userId,initialRunId,disabled,task,refreshCatalog,openRun,openApproval}:Props){
  const isAdmin=!!adminPath
  const canManageDue=!isAdmin && !!account && ['Owner','Manager','Accountant'].includes(account.workRole)
  const canPay=!isAdmin && !!account && ['Owner','Accountant'].includes(account.workRole)
  const [data,setData]=useState<PayablesResponse>()
  const [loadError,setLoadError]=useState('')
  const [revision,setRevision]=useState(0)
  const [viewMode,setViewMode]=useState<'periods'|'vendors'>('periods')
  const [filter,setFilter]=useState<PayableFilter>('all')
  const [vendorFilter,setVendorFilter]=useState('')
  const [search,setSearch]=useState('')
  const [selectedId,setSelectedId]=useState(initialRunId??'')
  const jump=useRef(initialRunId)
  const panel=useRef<HTMLElement>(null)
  const [notice,setNotice]=useState('')
  const [exporting,setExporting]=useState(false)
  const [exportReason,setExportReason]=useState('')
  const [exportOpen,setExportOpen]=useState(false)
  const headingId=useId()
  const vendorHeadingId=useId()

  const listRoute=adminPath?adminPath+'/payables':'payables'
  useEffect(()=>{
    let active=true
    setLoadError('')
    request<PayablesResponse>(listRoute)
      .then(res=>{if(active) setData(res)})
      .catch(e=>{if(active) setLoadError(e instanceof Error?e.message:'Không tải được dữ liệu công nợ.')})
    return ()=>{active=false}
  },[listRoute,revision])

  useEffect(()=>{
    if(initialRunId){jump.current=initialRunId;setSelectedId(initialRunId)}
  },[initialRunId])

  const today=data?.today??''
  const analysis=useMemo(()=>data?analyzePayables(data.items,data.today):null,[data])
  const filtered=useMemo(
    ()=>analysis?filterPayables(analysis.views,filter,vendorFilter,search):[],
    [analysis,filter,vendorFilter,search]
  )
  const filteredAnalysis=useMemo(
    ()=>data?analyzePayables(filtered.map(v=>v.item),data.today):null,
    [data,filtered]
  )
  const selectedView=useMemo(()=>selectedPayable(filtered,selectedId),[filtered,selectedId])
  useEffect(()=>{
    if(jump.current&&selectedView?.item.runId===jump.current&&panel.current){
      panel.current.focus({preventScroll:true})
      panel.current.scrollIntoView({block:'start'})
      jump.current=undefined
    }
  },[selectedView])

  function reload(){
    setRevision(n=>n+1)
    if(refreshCatalog) void refreshCatalog()
  }

  async function runExport(filteredOnly:boolean,reason?:string){
    if(!data||!analysis) return
    setExporting(true)
    setNotice('')
    try{
      await task(async()=>{
        const {payableReport,save}=await import('./excel.ts')
        let exportItems:PayableItem[]
        let exportPayments:PaymentTranche[]
        let exportToday=data.today
        if(isAdmin){
          const clean=(reason??'').trim()
          if(clean.length<5) throw Error('Nhập lý do xuất báo cáo từ 5 đến 300 ký tự.')
          const payload=await request<PayablesResponse>(adminPath+'/payables/export',{reason:clean})
          exportToday=payload.today
          exportPayments=payload.payments??[]
          exportItems=filteredOnly
            ?filterPayables(analyzePayables(payload.items,payload.today).views,filter,vendorFilter,search).map(v=>v.item)
            :payload.items
          setExportOpen(false);setExportReason('')
        }else{
          const current=await request<Account>('auth/me')
          if(account && current.userId!==account.userId) throw Error('Tài khoản đã thay đổi. Hãy tải lại trang.')
          if(userId && current.userId!==userId) throw Error('Tài khoản đã thay đổi. Hãy tải lại trang.')
          const payload=await request<PayablesResponse>('payables?includePayments=true')
          exportToday=payload.today
          exportPayments=payload.payments??[]
          exportItems=filteredOnly
            ?filterPayables(analyzePayables(payload.items,payload.today).views,filter,vendorFilter,search).map(v=>v.item)
            :payload.items
        }
        const vendorText=vendorFilter
          ?analysis.byVendor.find(v=>v.vendorId===vendorFilter)
          :undefined
        const scopeParts=[
          filteredOnly?payableFilterNames[filter]:'Tất cả kỳ công nợ',
          filteredOnly&&vendorText?vendorText.code+' · '+vendorText.vendor:'',
          filteredOnly&&search.trim()?'Tìm: '+search.trim():''
        ].filter(Boolean).join(' · ')
        const book=payableReport(exportItems,exportPayments,exportToday,companyName??account?.company??'',scopeParts)
        const suffix=filteredOnly?'loc':'tat-ca'
        await save(book,'Cong-no-nha-thau-'+exportToday+'-'+suffix+'.xlsx')
        setNotice('Đã xuất báo cáo công nợ Excel ('+exportItems.length+' kỳ).')
      })
    }finally{
      setExporting(false)
    }
  }

  const busy=disabled||exporting
  const summary=analysis?.totals

  return <section className="payables" aria-label="Quản lý công nợ nhà thầu">
    <div className="line">
      <div>
        <h1>Quản lý công nợ nhà thầu</h1>
        <p>
          {isAdmin?'Theo dõi tổng hợp công nợ đã duyệt. Mở chi tiết đợt thanh toán hoặc xuất Excel cần lý do và được ghi nhật ký.'
            :(account?roleNames[account.workRole]+' · ':'')+'Theo dõi tổng tiền phải trả, hạn thanh toán, công nợ quá hạn và thanh toán từng phần.'}
          {today&&' · Ngày đối chiếu: '+formatDate(today)+' (giờ VN)'}
        </p>
      </div>
      <div className="buttons">
        <button type="button" disabled={busy} onClick={()=>{setNotice('');setRevision(n=>n+1)}}><RefreshCw/>Tải lại</button>
        {data&&data.items.length>0&&(!isAdmin?<>
          <button type="button" disabled={busy||!filtered.length} onClick={()=>void runExport(true)}>
            <Download/>Xuất đang lọc ({filtered.length})
          </button>
          <button type="button" className="primary" disabled={busy} onClick={()=>void runExport(false)}>
            <Download/>Xuất báo cáo Excel
          </button>
        </>:<button type="button" className="primary" disabled={busy} aria-expanded={exportOpen}
            onClick={()=>setExportOpen(v=>!v)}><Download/>Xuất báo cáo Excel</button>)}
      </div>
    </div>

    {canManageDue&&account&&<ReminderSettings key={account.userId} account={account} revision={revision} disabled={busy} task={task}/>}

    {isAdmin&&exportOpen&&data&&data.items.length>0&&<article>
      <form className="payable-export-bar" onSubmit={e=>{
        e.preventDefault()
        const submitter=(e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement|null
        void runExport(submitter?.value==='filtered',exportReason)
      }}>
        <label>Lý do xuất báo cáo công nợ (5–300 ký tự)
          <input name="reason" value={exportReason} onChange={e=>setExportReason(e.target.value)}
            minLength={5} maxLength={300} required placeholder="Ví dụ: Đối chiếu công nợ theo yêu cầu hỗ trợ"/>
        </label>
        <div className="buttons">
          <button type="submit" value="all" className="primary" disabled={busy}>Ghi nhật ký và xuất tất cả</button>
          <button type="submit" value="filtered" disabled={busy||!filtered.length}>Xuất đang lọc ({filtered.length})</button>
          <button type="button" disabled={busy} onClick={()=>setExportOpen(false)}>Hủy</button>
        </div>
      </form>
    </article>}

    {notice&&<p className="payable-notice" role="status">{notice}</p>}
    {loadError&&<aside role="alert">{loadError}</aside>}

    {!data&&!loadError?<p role="status">Đang tải dữ liệu công nợ…</p>:
      data&&!data.items.length?<article className="payable-empty">
        <Wallet/>
        <h2>Chưa có công nợ nhà thầu</h2>
        <p>{isAdmin?'Doanh nghiệp này chưa có kỳ đối soát nào ở trạng thái Đã duyệt hoặc Đã thanh toán.'
          :'Sau khi kỳ đối soát được Trưởng phòng hoặc Chủ doanh nghiệp bấm Duyệt và khóa kỳ, khoản phải trả sẽ xuất hiện tự động tại đây.'}</p>
      </article>:summary&&analysis&&<>
        {summary.pendingReversalCount>0&&<div className="payable-banner reversal-banner" role="status">
          <div style={{display:'flex',alignItems:'center',gap:10,flexWrap:'wrap'}}>
            <RotateCcw aria-hidden="true"/>
            <span><strong>{summary.pendingReversalCount} yêu cầu hủy/đảo thanh toán đang chờ duyệt</strong></span>
          </div>
          <button type="button" disabled={busy} onClick={()=>{
            setViewMode('periods');setFilter('pendingReversal');setVendorFilter('');setSearch('');setSelectedId('')
          }}>
            Xem yêu cầu chờ duyệt
          </button>
        </div>}

        {summary.overdueCount>0&&<div className="payable-banner" role="status">
          <div style={{display:'flex',alignItems:'center',gap:10,flexWrap:'wrap'}}>
            <AlertTriangle aria-hidden="true"/>
            <span><strong>{summary.overdueCount} kỳ công nợ quá hạn</strong> · Tổng số dư quá hạn <strong>{money(summary.totalOverdue)}</strong></span>
          </div>
          <button type="button" disabled={busy} onClick={()=>{setViewMode('periods');setFilter('overdue')}}>
            Xem công nợ quá hạn
          </button>
        </div>}

        <div className="payable-metrics">
          <article>
            <span>Tổng tiền phải trả</span>
            <strong>{money(summary.totalPayable)}</strong>
            <small>{summary.count} kỳ đã duyệt · {analysis.byVendor.length} nhà thầu</small>
          </article>
          <article className="metric-paid">
            <span>Đã thanh toán</span>
            <strong>{money(summary.totalPaid)}</strong>
            <small>{summary.settledCount} kỳ tất toán · {summary.partialCount} kỳ trả một phần</small>
          </article>
          <article className="metric-remaining">
            <span>Còn phải trả</span>
            <strong>{money(summary.totalRemaining)}</strong>
            <small>{summary.openCount} kỳ chưa tất toán{summary.noDueDateCount>0?' · '+summary.noDueDateCount+' chưa đặt hạn':''}</small>
          </article>
          <article className={summary.overdueCount>0?'metric-overdue':''}>
            <span>Công nợ quá hạn</span>
            <strong>{money(summary.totalOverdue)}</strong>
            <small>
              {summary.overdueCount>0?summary.overdueCount+' kỳ quá hạn':'Không có kỳ quá hạn'}
              {summary.dueSoonCount>0?' · Sắp đến hạn: '+summary.dueSoonCount+' kỳ ('+money(summary.totalDueSoon)+')':''}
            </small>
          </article>
        </div>

        <article>
          <search>
            <div className="payable-filters">
              <label>Nhà thầu
                <select value={vendorFilter} disabled={busy} onChange={e=>setVendorFilter(e.target.value)}>
                  <option value="">Tất cả nhà thầu ({analysis.byVendor.length})</option>
                  {analysis.byVendor.map(v=><option key={v.vendorId} value={v.vendorId}>
                    {v.code} · {v.vendor}{v.vendorArchived?' (Đã ngừng)':''}
                  </option>)}
                </select>
              </label>
              <label>Tình trạng công nợ
                <select value={filter} disabled={busy} onChange={e=>setFilter(e.target.value as PayableFilter)}>
                  {(Object.keys(payableFilterNames) as PayableFilter[]).map(k=>
                    <option key={k} value={k}>{payableFilterNames[k]}</option>)}
                </select>
              </label>
              <label>Tìm kiếm
                <input type="search" value={search} disabled={busy} autoCorrect="off" spellCheck={false}
                  placeholder="Mã nhà thầu, tên hoặc MM/YYYY" onChange={e=>setSearch(e.target.value)}/>
              </label>
            </div>
          </search>
          <div className="line" style={{marginTop:14}}>
            <div className="payable-tabs" role="group" aria-label="Chế độ xem công nợ">
              <button type="button" aria-pressed={viewMode==='periods'} onClick={()=>setViewMode('periods')}>
                Theo kỳ công nợ ({filtered.length})
              </button>
              <button type="button" aria-pressed={viewMode==='vendors'} onClick={()=>setViewMode('vendors')}>
                Tổng hợp theo nhà thầu ({filteredAnalysis?.byVendor.length??0})
              </button>
            </div>
            {filteredAnalysis&&<span style={{fontSize:13}}>
              Đang hiện: <strong>{money(filteredAnalysis.totals.totalRemaining)}</strong> còn phải trả
              {filteredAnalysis.totals.overdueCount>0&&' · '+filteredAnalysis.totals.overdueCount+' kỳ quá hạn'}
            </span>}
          </div>
        </article>

        {viewMode==='vendors'?<article className="payable-card">
          <div className="line"><h2 id={vendorHeadingId}><Wallet/>Tổng hợp công nợ theo nhà thầu</h2></div>
          {!filteredAnalysis?.byVendor.length?<p className="empty">Không có nhà thầu phù hợp bộ lọc.</p>:
          <div className="payable-table-wrap" tabIndex={0} role="region" aria-labelledby={vendorHeadingId}>
            <table className="payable-table">
              <thead><tr>
                <th className="left">Nhà thầu</th>
                <th className="num">Kỳ chưa trả / Tổng</th>
                <th className="num">Tổng phải trả</th>
                <th className="num">Đã thanh toán</th>
                <th className="num">Còn phải trả</th>
                <th className="num">Công nợ quá hạn</th>
                <th className="left">Hạn gần nhất</th>
                <th className="num">Thao tác</th>
              </tr></thead>
              <tbody>{filteredAnalysis.byVendor.map(v=><tr key={v.vendorId} data-overdue={v.overdueCount>0?'true':undefined}>
                <th scope="row">
                  <div>{v.code} · {v.vendor}</div>
                  {v.vendorArchived&&<div className="sub">Đã ngừng sử dụng</div>}
                </th>
                <td className="num" data-label="Kỳ chưa trả / Tổng">{v.openCount} / {v.periodCount}</td>
                <td className="num" data-label="Tổng phải trả">{money(v.totalAmount)}</td>
                <td className="num" data-label="Đã thanh toán">{money(v.paidAmount)}</td>
                <td className="num" data-label="Còn phải trả"><strong>{money(v.remainingAmount)}</strong></td>
                <td className="num" data-label="Công nợ quá hạn">
                  {v.overdueCount>0?<span className="pay-badge overdue">{money(v.overdueAmount)} · {v.overdueCount} kỳ</span>:'—'}
                </td>
                <td className="left" data-label="Hạn gần nhất">{v.nearestDueDate?formatDate(v.nearestDueDate):'—'}</td>
                <td className="actions-cell">
                  <button type="button" className="link" onClick={()=>{setVendorFilter(v.vendorId);setViewMode('periods')}}>
                    Xem các kỳ
                  </button>
                </td>
              </tr>)}</tbody>
            </table>
          </div>}
        </article>:<article className="payable-card">
          <div className="line"><h2 id={headingId}><Receipt/>Danh sách công nợ theo kỳ</h2></div>
          {!selectedView&&filtered.length>0&&<p role="status">Kỳ đã chọn không còn trong danh sách. Chọn một kỳ để xem chi tiết.</p>}
          {!filtered.length?<p className="empty">Không có kỳ công nợ phù hợp bộ lọc.
            {filter==='pendingReversal'&&<button type="button" className="link" onClick={()=>setFilter('all')}>Xem tất cả trạng thái</button>}
          </p>:
          <div className="payable-table-wrap" tabIndex={0} role="region" aria-labelledby={headingId}>
            <table className="payable-table">
              <thead><tr>
                <th className="left">Nhà thầu &amp; Kỳ</th>
                <th className="num">Tổng phải trả</th>
                <th className="num">Đã thanh toán</th>
                <th className="num">Còn phải trả</th>
                <th className="left">Hạn thanh toán</th>
                <th className="left">Trạng thái</th>
                <th className="num">Thao tác</th>
              </tr></thead>
              <tbody>{filtered.map(view=>{
                const {item}=view
                const active=selectedView?.item.runId===item.runId
                return <tr key={item.runId} data-selected={active?'true':undefined}
                  data-overdue={view.dueState==='overdue'?'true':undefined}>
                  <th scope="row">
                    <div>{item.code} · {item.vendor}</div>
                    <div className="sub">Kỳ {monthLabel(item.month)} · Phiên #{item.version}</div>
                  </th>
                  <td className="num" data-label="Tổng phải trả">{money(view.total)}</td>
                  <td className="num" data-label="Đã thanh toán">
                    <div>{money(view.paid)}</div>
                    <div className="payable-progress">
                      <progress value={view.progress} max={100} aria-label={'Đã thanh toán '+view.progress+'%'}/>
                      <span>{view.progress}% · {item.paymentCount} đợt</span>
                    </div>
                  </td>
                  <td className="num" data-label="Còn phải trả"><strong>{money(view.remaining)}</strong></td>
                  <td className="left" data-label="Hạn thanh toán">
                    <div>{formatDate(item.dueDate)}</div>
                    <span className={'pay-badge '+view.dueState}>{dueLabel(view)}</span>
                  </td>
                  <td className="left" data-label="Trạng thái">
                    <span className={'pay-badge '+item.status}>{payableStatusNames[item.status]}</span>
                    {item.hasPendingReversal&&<span className="pay-badge pendingReversal" style={{marginLeft:6}}>Chờ duyệt đảo</span>}
                  </td>
                  <td className="actions-cell">
                    <button type="button" className={active?'primary':'link'}
                      onClick={()=>{
                        if(active)panel.current?.scrollIntoView({block:'start'})
                        else jump.current=item.runId
                        setSelectedId(item.runId);setNotice('')
                      }}>
                      {active?'Đang xem':item.hasPendingReversal?'Xem yêu cầu đảo':canPay&&view.remaining>0n?'Thanh toán / Chi tiết':'Chi tiết'}
                    </button>
                  </td>
                </tr>
              })}</tbody>
            </table>
          </div>}
        </article>}

        {selectedView&&<section ref={panel} tabIndex={-1} aria-label="Chi tiết công nợ đã chọn"><PayableDetailPanel
          key={selectedView.item.runId+'-'+revision}
          view={selectedView}
          today={today}
          account={account}
          isAdmin={isAdmin}
          adminPath={adminPath}
          canManageDue={canManageDue}
          canPay={canPay}
          disabled={busy}
          task={task}
          onChanged={msg=>{setNotice(msg);reload()}}
          openRun={openRun}
          openApproval={openApproval}
        /></section>}
      </>}
  </section>
}

type DetailProps={
  view:PayableView
  today:string
  account?:Account
  isAdmin:boolean
  adminPath?:string
  canManageDue:boolean
  canPay:boolean
  disabled:boolean
  task:(work:()=>Promise<void>)=>Promise<void>|void
  onChanged:(message:string)=>void
  openRun?:(run:RunRef)=>void
  openApproval?:(runId:string)=>void
}

function PayableDetailPanel({view,today,account,isAdmin,adminPath,canManageDue,canPay,disabled,task,onChanged,openRun,openApproval}:DetailProps){
  const {item}=view
  const [detail,setDetail]=useState<PayableDetailResponse>()
  const [error,setError]=useState('')
  const [adminReason,setAdminReason]=useState('')
  const [dueDate,setDueDate]=useState(item.dueDate??(today?addDays(today,15):''))
  const [dueNote,setDueNote]=useState(item.dueDateNote??'')
  const [payAmount,setPayAmount]=useState(item.remainingAmount)
  const [payTouched,setPayTouched]=useState(false)
  const [payDate,setPayDate]=useState(today)
  const [reference,setReference]=useState('')
  const [payNote,setPayNote]=useState('')
  const [revTargetSeq,setRevTargetSeq]=useState<number|null>(null)
  const [revReason,setRevReason]=useState('')
  const [decisionNote,setDecisionNote]=useState('')
  const dueFormHeading=useId()
  const payFormHeading=useId()
  const amountErrorId=useId()
  const amountHintId=useId()
  const referenceErrorId=useId()

  useEffect(()=>{
    if(isAdmin) return
    let active=true
    setError('')
    request<PayableDetailResponse>('payables/'+item.runId)
      .then(res=>{
        if(!active) return
        setDetail(res)
        setDueDate(res.item.dueDate??(res.today?addDays(res.today,15):''))
        setDueNote(res.item.dueDateNote??'')
        setPayAmount(res.item.remainingAmount)
        setPayDate(res.today)
      })
      .catch(e=>{if(active) setError(e instanceof Error?e.message:'Không tải được chi tiết công nợ.')})
    return ()=>{active=false}
  },[isAdmin,item.runId])

  const liveItem=detail?.item??item
  const liveToday=detail?.today??today
  const liveView=useMemo(()=>analyzePayables([liveItem],liveToday).views[0],[liveItem,liveToday])
  const payments=detail?.payments??[]
  const reversals=detail?.reversals??[]
  const pendingReversal=reversals.find(r=>r.status==='Pending')
  const resolvedReversals=reversals.filter(r=>r.status!=='Pending')
  const referenceError=paymentReferenceError(reference,payments)
  const parsedPay=parsePaymentAmount(payAmount,liveView.remaining)
  const showPayError=payTouched && !!parsedPay.error

  function submitReversalRequest(e:FormEvent<HTMLFormElement>,target:PaymentTranche){
    e.preventDefault()
    const clean=revReason.trim()
    if([...clean].length<5){setError('Nhập lý do hủy/đảo dài từ 5 đến 300 ký tự.');return}
    setError('')
    void task(async()=>{
      await request('payables/'+item.runId+'/reversals',{targetSequence:target.sequence,reason:clean})
      setRevTargetSeq(null);setRevReason('')
      onChanged('Đã gửi yêu cầu hủy/đảo Đợt #'+target.sequence+' ('+target.reference+'). Chờ người duyệt xử lý.')
    })
  }

  function decideReversal(rev:PaymentReversal,action:'approve'|'reject'|'cancel'){
    const clean=decisionNote.trim()
    if(action==='reject'&&[...clean].length<5){setError('Nhập lý do từ chối dài từ 5 đến 300 ký tự.');return}
    const title=item.code+' · '+item.vendor+' · kỳ '+monthLabel(item.month)
    if(action==='approve'&&!window.confirm('Duyệt hủy/đảo Đợt #'+rev.targetSequence+' ('+cash(rev.amount)+', chứng từ '+rev.targetReference+') cho '+title+'? Hệ thống sẽ ghi bút toán đảo âm và cộng lại số dư còn phải trả.'))return
    if(action==='cancel'&&!window.confirm('Rút lại yêu cầu hủy/đảo Đợt #'+rev.targetSequence+' ('+rev.targetReference+')?'))return
    setError('')
    void task(async()=>{
      await request('payables/'+item.runId+'/reversals/'+rev.reversalId+'/decide',{action,note:clean||undefined})
      setDecisionNote('')
      onChanged(action==='approve'
        ?'Đã duyệt đảo Đợt #'+rev.targetSequence+' ('+cash(rev.amount)+'). Đã ghi bút toán đảo và cập nhật lại số dư công nợ.'
        :action==='reject'?'Đã từ chối yêu cầu hủy/đảo Đợt #'+rev.targetSequence+'.'
        :'Đã rút lại yêu cầu hủy/đảo Đợt #'+rev.targetSequence+'.')
    })
  }

  function submitAdminDetail(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    if(!adminPath) return
    const clean=adminReason.trim()
    if(clean.length<5){setError('Nhập lý do dài từ 5 đến 300 ký tự.');return}
    setError('')
    void task(async()=>{
      const res=await request<PayableDetailResponse>(adminPath+'/payables/'+item.runId,{reason:clean})
      setDetail(res)
    })
  }

  function submitDueDate(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    if(!dueDate){setError('Chọn ngày hạn thanh toán.');return}
    setError('')
    void task(async()=>{
      await request('payables/'+item.runId+'/due-date',{dueDate,note:dueNote.trim()||undefined})
      onChanged('Đã cập nhật hạn thanh toán '+formatDate(dueDate)+' cho '+item.code+' · kỳ '+monthLabel(item.month)+'.')
    })
  }

  function submitPayment(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    setPayTouched(true)
    if(!parsedPay.amount){setError(parsedPay.error??'Kiểm tra số tiền thanh toán.');return}
    const cleanRef=reference.trim()
    if(!cleanRef){setError('Nhập mã chứng từ thanh toán.');return}
    if(referenceError)return
    const paying=BigInt(parsedPay.amount)
    const isFull=paying===liveView.remaining
    const title=item.code+' · '+item.vendor+' · kỳ '+monthLabel(item.month)
    const prompt=isFull
      ?'Xác nhận thanh toán tất toán '+money(paying)+' cho '+title+' theo chứng từ '+cleanRef+'?'
      :'Xác nhận thanh toán đợt #'+(payments.length+1)+' số tiền '+money(paying)+' (còn lại '+money(liveView.remaining-paying)+') cho '+title+' theo chứng từ '+cleanRef+'?'
    if(!window.confirm(prompt)) return
    setError('')
    void task(async()=>{
      await request('payables/'+item.runId+'/payments',{
        amount:parsedPay.amount,
        paidDate:payDate||undefined,
        reference:cleanRef,
        note:payNote.trim()||undefined,
        expectedSequence:liveItem.ledgerCount??payments.length
      })
      onChanged((isFull?'Đã tất toán ':'Đã ghi nhận đợt thanh toán ')+money(paying)+' ('+cleanRef+') cho '+title+'.')
    })
  }

  return <article className="payable-detail">
    <div className="line">
      <div>
        <small>CHI TIẾT CÔNG NỢ · KỲ {monthLabel(liveItem.month)} · PHIÊN #{liveItem.version}</small>
        <h2>{liveItem.code} · {liveItem.vendor}</h2>
      </div>
      <div className="buttons">
        {openApproval&&<button type="button" disabled={disabled} onClick={()=>openApproval(liveItem.runId)}>Xem phê duyệt</button>}
        {openRun&&<button type="button" disabled={disabled} onClick={()=>openRun({
          runId:liveItem.runId,vendor:liveItem.vendor,month:liveItem.month,version:liveItem.version
        })}><FileCheck2/>Xem đối soát</button>}
      </div>
    </div>

    <div className="payable-detail-grid">
      <div><span>Tổng phải trả</span><strong>{money(liveView.total)}</strong></div>
      <div><span>Đã thanh toán ({liveView.progress}%)</span><strong>{money(liveView.paid)}</strong></div>
      <div><span>Còn phải trả</span><strong>{money(liveView.remaining)}</strong></div>
      <div className={liveView.dueState==='overdue'?'is-overdue':''}>
        <span>Hạn thanh toán</span>
        <strong>{formatDate(liveItem.dueDate)}</strong>
        <span className={'pay-badge '+liveView.dueState} style={{marginTop:4}}>{dueLabel(liveView)}</span>
      </div>
    </div>

    {liveItem.dueDateNote&&<p style={{fontSize:13}}>
      <CalendarClock style={{width:15,height:15,verticalAlign:'text-bottom',marginRight:6}}/>
      Ghi chú hạn thanh toán: <strong>{liveItem.dueDateNote}</strong>
      {liveItem.dueDateByEmail&&' · Cập nhật bởi '+liveItem.dueDateByEmail}
    </p>}

    {error&&<aside role="alert" style={{marginTop:12}}>{error}</aside>}

    {isAdmin&&!detail?<form className="payable-export-bar" style={{marginTop:16}} onSubmit={submitAdminDetail}>
      <label>Lý do xem chi tiết đợt thanh toán và chứng từ (5–300 ký tự)
        <input name="reason" value={adminReason} onChange={e=>setAdminReason(e.target.value)}
          minLength={5} maxLength={300} required placeholder="Ví dụ: Hỗ trợ kiểm tra chứng từ thanh toán"/>
      </label>
      <button type="submit" className="primary" disabled={disabled}>Ghi nhật ký và mở chi tiết</button>
    </form>:<>
      {!isAdmin&&!detail?<p role="status" style={{marginTop:14}}>Đang tải lịch sử thanh toán…</p>:<>
        {pendingReversal&&<section className="reversal-pending" aria-label="Yêu cầu hủy/đảo thanh toán chờ duyệt">
          <div className="line">
            <h3><RotateCcw style={{width:17,height:17,verticalAlign:'text-bottom',marginRight:6}}/>Yêu cầu hủy/đảo Đợt #{pendingReversal.targetSequence} đang chờ duyệt</h3>
            <span className="pay-badge pendingReversal">Chờ duyệt đảo</span>
          </div>
          <p>Số tiền đảo: <strong>-{cash(pendingReversal.amount)}</strong> · Chứng từ gốc: <strong>{pendingReversal.targetReference}</strong></p>
          <p>Người đề xuất: <strong>{pendingReversal.requestedByEmail}</strong> ({roleNames[pendingReversal.requestedByRole]??pendingReversal.requestedByRole}) · {new Date(pendingReversal.createdAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</p>
          <p>Lý do: <strong>{pendingReversal.reason}</strong></p>
          <p className="reversal-lock-note">Đang tạm khóa ghi nhận thanh toán mới và tất toán trên kỳ này cho tới khi yêu cầu đảo được xử lý.</p>
          {!isAdmin&&account&&(canApproveReversal(pendingReversal,account.workRole,account.userId)?<div className="reversal-decision">
            <label>Ghi chú duyệt / Lý do từ chối (từ chối cần 5–300 ký tự)
              <input name="decisionNote" value={decisionNote} maxLength={300} disabled={disabled}
                onChange={e=>setDecisionNote(e.target.value)} placeholder="Nhập ghi chú duyệt hoặc lý do từ chối"/>
            </label>
            <div className="buttons">
              <button type="button" className="primary" disabled={disabled} onClick={()=>decideReversal(pendingReversal,'approve')}>
                <Check/>Duyệt đảo (-{cash(pendingReversal.amount)})
              </button>
              <button type="button" disabled={disabled||[...decisionNote.trim()].length<5} onClick={()=>decideReversal(pendingReversal,'reject')}>
                <X/>Từ chối đảo
              </button>
            </div>
          </div>:account.userId===pendingReversal.requestedById?<div className="reversal-decision">
            <p className="sub">Người đề xuất không được tự duyệt yêu cầu đảo. Chờ Trưởng phòng hoặc Chủ doanh nghiệp khác phê duyệt.</p>
            <div className="buttons">
              <button type="button" disabled={disabled} onClick={()=>decideReversal(pendingReversal,'cancel')}>
                <X/>Rút lại yêu cầu
              </button>
            </div>
          </div>:account.userId===pendingReversal.originalActorId?<p className="sub">Người ghi đợt thanh toán gốc không được tự duyệt đảo. Chờ Trưởng phòng hoặc Chủ doanh nghiệp khác phê duyệt.</p>
            :<p className="sub">Chỉ Trưởng phòng hoặc Chủ doanh nghiệp (khác người đề xuất và người ghi đợt gốc) được duyệt hoặc từ chối.</p>)}
        </section>}

        {!isAdmin&&liveView.remaining>0n&&(canManageDue||canPay)&&<div className="payable-forms">
          {canManageDue&&<form className="payable-form" aria-labelledby={dueFormHeading} onSubmit={submitDueDate}>
            <fieldset disabled={disabled}>
              <legend id={dueFormHeading}>Hạn thanh toán</legend>
              <label>Ngày đến hạn thanh toán
                <input type="date" name="dueDate" value={dueDate} required min="2000-01-01" max="9998-12-31"
                  onChange={e=>setDueDate(e.target.value)}/>
              </label>
              {liveToday&&<div className="payable-quick">
                {[7,15,30].map(d=><button key={d} type="button" onClick={()=>setDueDate(addDays(liveToday,d))}>
                  +{d} ngày ({formatDate(addDays(liveToday,d))})
                </button>)}
              </div>}
              <label>Ghi chú hạn thanh toán (tùy chọn)
                <input name="dueNote" value={dueNote} maxLength={300} onChange={e=>setDueNote(e.target.value)}
                  placeholder="Ví dụ: Thanh toán trong 15 ngày sau duyệt"/>
              </label>
              <div className="buttons">
                <button type="submit"><Check/>Lưu hạn thanh toán</button>
              </div>
            </fieldset>
          </form>}

          {canPay&&!pendingReversal&&<form className="payable-form" aria-labelledby={payFormHeading} onSubmit={submitPayment}>
            <fieldset disabled={disabled}>
              <legend id={payFormHeading}>Ghi nhận thanh toán · Đợt #{(liveItem.ledgerCount??payments.length)+1}</legend>
              <label>Số tiền thanh toán (đồng)
                <span id={amountHintId}>Còn phải trả {money(liveView.remaining)}. Có thể trả từng phần hoặc trả đủ.</span>
                <input name="amount" inputMode="numeric" autoComplete="off" maxLength={30} required
                  value={payAmount} aria-invalid={showPayError?'true':'false'}
                  aria-describedby={showPayError?amountHintId+' '+amountErrorId:amountHintId}
                  onChange={e=>{setPayAmount(e.target.value);if(error)setError('')}}
                  onBlur={()=>setPayTouched(true)}
                  placeholder="Ví dụ 500.000"/>
                {showPayError&&<span id={amountErrorId} className="field-error">Lỗi: {parsedPay.error}</span>}
              </label>
              <div className="payable-quick">
                <button type="button" onClick={()=>{setPayAmount(shareAmount(liveView.remaining,25));setPayTouched(false)}}>25%</button>
                <button type="button" onClick={()=>{setPayAmount(shareAmount(liveView.remaining,50));setPayTouched(false)}}>50%</button>
                <button type="button" onClick={()=>{setPayAmount(liveView.remaining.toString());setPayTouched(false)}}>Trả hết phần còn lại</button>
              </div>
              <label>Ngày thanh toán thực tế
                <input type="date" name="paidDate" value={payDate} required min="2000-01-01" max={liveToday}
                  onChange={e=>setPayDate(e.target.value)}/>
                <span>Chọn ngày đến hết {formatDate(liveToday)} theo giờ Việt Nam.</span>
              </label>
              <label>Mã chứng từ thanh toán
                <input name="reference" value={reference} maxLength={80} required autoCorrect="off" spellCheck={false}
                  aria-invalid={!!referenceError} aria-describedby={referenceError?referenceErrorId:undefined}
                  onChange={e=>setReference(e.target.value)} placeholder="Ví dụ UNC-001 hoặc PC-12"/>
                {referenceError&&<span id={referenceErrorId} className="field-error" role="alert">{referenceError}</span>}
              </label>
              <label>Ghi chú đợt thanh toán (tùy chọn)
                <input name="payNote" value={payNote} maxLength={300} onChange={e=>setPayNote(e.target.value)}
                  placeholder="Ví dụ: Thanh toán đợt 1 theo hợp đồng"/>
              </label>
              <div className="buttons">
                <button type="submit" className="primary" disabled={!!referenceError}>
                  <Check/>
                  {parsedPay.amount
                    ?(BigInt(parsedPay.amount)===liveView.remaining
                      ?'Tất toán '+cash(parsedPay.amount)
                      :'Ghi nhận trả '+cash(parsedPay.amount))
                    :'Ghi nhận thanh toán'}
                </button>
              </div>
            </fieldset>
          </form>}
        </div>}

        <section className="payable-tranches">
          <h3><History style={{width:17,height:17,verticalAlign:'text-bottom',marginRight:6}}/>Lịch sử các đợt thanh toán ({payments.length})</h3>
          {!payments.length?<p style={{marginTop:8}}>Chưa ghi nhận đợt thanh toán nào. VendorCheck chỉ ghi nhận chứng từ, không thực hiện chuyển khoản ngân hàng.</p>:
            <ol>{payments.map(p=>{
              const isReversal=p.kind==='Reversal'
              const isReversed=!isReversal && !!p.reversedBySequence
              const canRequestRev=!isAdmin && canPay && !isReversal && !isReversed && !pendingReversal
              return <li key={p.sequence} className={isReversal?'tranche-reversal':isReversed?'tranche-reversed':undefined}>
                <div>
                  <strong>
                    {isReversal?'Đợt #'+p.sequence+' · Bút toán đảo Đợt #'+p.reversesSequence:'Đợt #'+p.sequence} · Ngày {formatDate(p.paidDate)}
                  </strong>
                  <strong className={'tranche-amt'+(isReversal?' negative':'')}>{cash(p.amount)}</strong>
                </div>
                <div>
                  <span>
                    Chứng từ: <strong>{p.reference}</strong>
                    {isReversal?<span className="pay-badge reversal" style={{marginLeft:8}}>Bút toán đảo</span>
                      :isReversed?<span className="pay-badge reversed" style={{marginLeft:8}}>Đã hủy/đảo bởi đợt #{p.reversedBySequence}</span>
                      :<span className="pay-badge settled" style={{marginLeft:8}}>Hiệu lực</span>}
                  </span>
                  <time dateTime={p.createdAt}>{new Date(p.createdAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</time>
                </div>
                <p>
                  {isReversal?'Duyệt đảo: ':''}{p.actorEmail} · {roleNames[p.workRole]??p.workRole}
                  {isReversal&&p.requestedByEmail?' · Đề xuất: '+p.requestedByEmail+(p.requestedByRole?' ('+(roleNames[p.requestedByRole]??p.requestedByRole)+')':''):''}
                  {p.note?' · '+p.note:''}
                </p>
                {canRequestRev&&(revTargetSeq===p.sequence?<form className="reversal-inline-form" onSubmit={e=>submitReversalRequest(e,p)}>
                  <label>Lý do yêu cầu hủy/đảo Đợt #{p.sequence} (5–300 ký tự)
                    <input name="reversalReason" value={revReason} maxLength={300} required disabled={disabled}
                      onChange={e=>setRevReason(e.target.value)} placeholder="Ví dụ: Ghi nhầm số tiền 250.000 đ thay vì 200.000 đ"/>
                  </label>
                  <div className="buttons">
                    <button type="submit" className="primary" disabled={disabled||[...revReason.trim()].length<5}>
                      <RotateCcw/>Gửi yêu cầu đảo
                    </button>
                    <button type="button" disabled={disabled} onClick={()=>{setRevTargetSeq(null);setRevReason('')}}>Hủy</button>
                  </div>
                </form>:<div style={{marginTop:4}}>
                  <button type="button" className="link" disabled={disabled} onClick={()=>{setRevTargetSeq(p.sequence);setRevReason('');setError('')}}>
                    <RotateCcw style={{width:14,height:14}}/>Yêu cầu hủy/đảo đợt này
                  </button>
                </div>)}
              </li>
            })}</ol>}
        </section>

        {resolvedReversals.length>0&&<section className="payable-tranches">
          <h3><RotateCcw style={{width:17,height:17,verticalAlign:'text-bottom',marginRight:6}}/>Nhật ký yêu cầu hủy/đảo ({resolvedReversals.length})</h3>
          <ol>{resolvedReversals.map(r=><li key={r.reversalId}>
            <div>
              <strong>Đợt #{r.targetSequence} ({r.targetReference}) · {cash(r.amount)}</strong>
              <span className={'pay-badge rev-'+r.status}>{reversalStatusNames[r.status]}</span>
            </div>
            <p>Đề xuất · {r.requestedByEmail} ({roleNames[r.requestedByRole]??r.requestedByRole}) · <time dateTime={r.createdAt}>{new Date(r.createdAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</time></p>
            <p>Lý do đề xuất · {r.reason}</p>
            {r.resolvedByEmail&&<p>
              Xử lý: {r.resolvedByEmail} ({r.resolvedByRole?(roleNames[r.resolvedByRole]??r.resolvedByRole):''})
              {r.resolvedAt?' · '+new Date(r.resolvedAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}):''}
              {r.reversalSequence?' · Ghi bút toán đảo Đợt #'+r.reversalSequence:''}
              {r.decisionNote?' · Ghi chú: '+r.decisionNote:''}
            </p>}
          </li>)}</ol>
        </section>}
      </>}
    </>}
  </article>
}
