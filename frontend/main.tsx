/// <reference types="vite/client" />
import React, {useState} from 'react'
import {createRoot,hydrateRoot} from 'react-dom/client'
import {Package,LayoutDashboard,FileInput,ChartPie,ListChecks,History,ChartColumn,FileSignature,ClipboardCheck,Wallet,Download,FileSpreadsheet,ArrowRight,FlaskConical,RotateCcw,Search,UploadCloud,TriangleAlert} from 'lucide-react'
import {summarize,filterRows,compare,entries,extraText,samples,statuses,suggest,type Sheet,type Result} from './check.ts'
import './style.css'
import {Contracts,PriceNotice,PriceReview} from './Contracts.tsx'
import {effective,monthLabel,templateHeaders} from './pricing.ts'
import {checkPeriod,compactRows,inspectPayload} from './preflight.ts'
import {Admin} from './Admin.tsx'
import {AdminContact} from './AdminContact.tsx'
import {Approvals} from './Approvals.tsx'
import {latestRuns,roleNames} from './approval.ts'
import {CostDashboard,useCostThreshold} from './CostDashboard.tsx'
import type {RunRef} from './costs.ts'
import {Payables} from './Payables.tsx'
import {RunList} from './RunList.tsx'
import {request,fromHistory,type Catalog,type RunDetail,type Review} from './api.ts'
import {AuthGate, type Account} from './Auth.tsx'
import {guides,Landing} from './Landing.tsx'
import './landing.css'
import './guides.css'

import {Shell,type Destination} from './Shell.tsx'
import {Overview} from './Overview.tsx'
import {Subscription,Renewal} from './Subscription.tsx'
import './workspace.css'

const labels=['Bảng công nhà máy','Bảng kê nhà thầu']
const emptyId='00000000-0000-0000-0000-000000000000'
const fmt=(n?:number|null)=>n==null?'—':n.toLocaleString('vi-VN')
type Source={sheet:Sheet,map:number[]}
function source(sheet:Sheet,index:number){return {sheet,map:suggest(sheet,index?'vendor':'factory')}}
function App({account,logout}:{account:Account,logout:()=>void}){
  const [view,setView]=useState(0)
  const [vendor,setVendor]=useState('')
  const [period,setPeriod]=useState('')
  const [vendorId,setVendorId]=useState('')
  const [catalog,setCatalog]=useState<Catalog>({vendors:[],runs:[]})
  const contract=effective(catalog.contracts,vendorId,period)
  const [review,setReview]=useState<Review|null>(null)
  const [version,setVersion]=useState(0)
  const threshold=useCostThreshold()
  const prepare=account.workRole==='Owner'||account.workRole==='Reconciler'
  const [section,setSection]=useState<'home'|'subscription'|'work'|'history'|'costs'|'contracts'|'approval'|'payables'>('home')
  const [loaded,setLoaded]=useState(false)
  const [runId,setRunId]=useState('')
  const [approvalId,setApprovalId]=useState('')
  const [payableId,setPayableId]=useState('')
  const current=React.useMemo(()=>latestRuns(catalog.runs).find(r=>r.vendorId===vendorId&&r.month===period+'-01'),
    [catalog.runs,vendorId,period])
  const locked=current&&['Confirmed','Approved','Paid'].includes(current.state)
  function showApproval(id:string){
    void task(async()=>{await refresh();setApprovalId(id);setSection('approval')})
  }
  function showPayable(id=''){
    void task(async()=>{await refresh();setPayableId(id);setSection('payables')})
  }
  const [fromArchive,setFromArchive]=useState(false)
  async function refresh(){
    setCatalog(await request<Catalog>('reconciliations'))
    setLoaded(true)
  }
  React.useEffect(()=>{void task(refresh)},[])
  const [expanded,setExpanded]=useState('')
  const [files,setFiles]=useState<(Source|null)[]>([null,null])
  const [result,setResult]=useState<Result[]>([])
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const errorBox=React.useRef<HTMLElement>(null)
  React.useEffect(()=>{if(error)errorBox.current?.focus()},[error])
  const [search,setSearch]=useState('')
  const [filter,setFilter]=useState(-1)
  const [page,setPage]=useState(0)
  const ready=files.every(Boolean)
  const money=files.every(f=>f && f.map[3]>=0)
  function reset(next:(Source|null)[]){
    setExpanded('');setView(0);setVersion(0);setRunId('');setFromArchive(false);setSection('work')
    setReview(null);setFiles(next);setResult([]);setError('');setFilter(-1);setSearch('');setPage(0)
  }
  function replace(i:number,file:Source|null){reset(files.map((f,j)=>j===i?file:f))}
  async function task(work:()=>Promise<void>){
    setError(''); setBusy(true)
    try {await work()} catch(e){setError(e instanceof Error?e.message:'Không thể xử lý file.')} finally {setBusy(false)}
  }
  function upload(i:number,file:File){
    if(demoFiles){setVendorId('');setVendor('');setPeriod('');reset([null,null])}
    else replace(i,null)
    void task(async()=>{
      if(file.size>5242880)throw Error('File vượt quá 5 MB.')
      const {read}=await import('./excel.ts')
      const next=source(await read(file.name,await file.arrayBuffer()),i)
      if(demoFiles) reset(i===0?[next,null]:[null,next])
      else replace(i,next)
    })
  }
  function run(list:(Source|null)[],sample=false){
    if(!sample){
      const confirmItems=periodCheck.warnings.filter(w=>w.confirm)
      if(confirmItems.length>0){
        const chosen=period?monthLabel(period+'-01'):''
        const details=confirmItems.map(w=>'• '+w.message).join('\n')
        if(!window.confirm(details+'\n\nVẫn tiếp tục đối soát và lưu vào kỳ '+chosen+'?')) return
      }
    }
    reset(list)
    void task(async()=>{
      const [factory,items]=list.map(f=>entries(f!.sheet,f!.map))
      if(sample){
        await request('auth/me')
      }else{
        if(!vendorId || !period) throw Error('Chọn nhà thầu và kỳ đối soát trước khi lưu.')
        const query=new URLSearchParams({vendorId,month:period+'-01',expectedContractId:contract?.contractId??emptyId,
          expectedLatestRunId:current?.runId??emptyId})
        const saved=await request<{runId:string,version:number,review:Review|null}>('reconciliations?'+query,
          {factory:compactRows(factory),vendor:compactRows(items)},{compress:true})
        setVersion(saved.version);setReview(saved.review);setRunId(saved.runId)
      }
      setResult(compare(factory,items));setView(1)
    })
  }
  function loadRun(run:RunRef){
    if(!canDiscard())return
    void task(async()=>{
      const detail=await request<RunDetail>('reconciliations/'+run.runId+'?includeContract=true')
      reset([null,null]);setFromArchive(true);setVersion(run.version);setRunId(run.runId)
      setVendor(run.vendor);setVendorId('');setPeriod(run.month.slice(0,7))
      setReview(detail.review);setResult(fromHistory(detail.rows));setView(1)
    })
  }
  const shown=filterRows(result,filter,search)
  const stats=React.useMemo(()=>summarize(result),[result])
  const pages=Math.ceil(shown.length/50)
  function inspect(status:number){
    setFilter(status);setSearch('');setPage(0);setExpanded('');setView(2)
  }
  function download(rows:Result[]){
    void task(async()=>{
      const {save,report}=await import('./excel.ts')
      const current=await request<Account>('auth/me')
      if(current.userId!==account.userId) throw Error('Tài khoản đã thay đổi. Hãy tải lại trang.')
      await save(report(rows,fromArchive?labels:files.map(f=>f!.sheet.name),vendor.trim(),period,review),
        rows===result?'VendorCheck.xlsx':'VendorCheck-loc.xlsx')
    })
  }
  const demoFiles=files.some(f=>f && samples.includes(f.sheet))
  const hasDraft=!demoFiles&&!version&&files.some(Boolean)
  function canDiscard(){
    return !hasDraft||window.confirm('Tệp vừa chọn chưa được lưu. Bạn muốn bỏ tệp và cách ghép cột hiện tại để tiếp tục?')
  }
  React.useEffect(()=>{
    if(!hasDraft)return
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[hasDraft])
  function demo(){
    if(!canDiscard())return
    setVendorId('');setVendor('Nhà thầu mẫu');setPeriod('2026-12');run(samples.map(source),true)
  }
  const periodCheck=React.useMemo(
    ()=>demoFiles?{warnings:[],suggestedPeriod:null,detected:[[],[]] as [string[],string[]]}
      :checkPeriod({period,files:files.map(f=>f?.sheet??null),contracts:catalog.contracts,vendorId,existingRun:current}),
    [demoFiles,period,files,catalog.contracts,vendorId,current]
  )
  const validation=React.useMemo(()=>{
    if(demoFiles || !ready) return null
    try{
      const [factory,items]=files.map(f=>entries(f!.sheet,f!.map))
      return {payload:inspectPayload(factory,items)}
    }catch(e){return {invalid:e instanceof Error?e.message:'Kiểm tra cột và dữ liệu trong hai bảng.'}}
  },[demoFiles,ready,files])
  const payloadStatus=validation?.payload
  const payloadBlocked=payloadStatus?.level==='blocked'||!!validation?.invalid
  const workNames=['Nhập dữ liệu','Kết quả','Chi tiết']
  const names={home:'Tổng quan',subscription:'Gói dịch vụ',history:'Lịch sử',approval:'Phê duyệt',payables:'Công nợ',costs:'Chi phí',contracts:'Hợp đồng',work:workNames[view]}
  function navigate(key:'home'|'history'|'costs'|'contracts'){
    void task(async()=>{await refresh();setSection(key)})
  }
  function input(){
    if(fromArchive||demoFiles){reset([null,null]);setVendorId('');setVendor('');setPeriod('')}
    setSection('work');setView(0);void task(refresh)
  }
  const items:Destination[]=[{name:names.home,icon:LayoutDashboard,group:'Không gian làm việc',quick:true,go:()=>navigate('home')}]
  if(prepare)items.push({name:workNames[0],icon:FileInput,quick:true,go:input})
  if(result.length){
    for(const index of [1,2])items.push({name:workNames[index],icon:index===1?ChartPie:ListChecks,go:()=>{setSection('work');setView(index)}})
  }
  items.push({name:names.approval,icon:ClipboardCheck,quick:true,go:()=>showApproval(runId)},
    {name:names.payables,icon:Wallet,quick:true,go:()=>showPayable()},
    {name:names.history,icon:History,group:'Tra cứu',quick:!prepare,go:()=>navigate('history')},
    {name:names.costs,icon:ChartColumn,go:()=>navigate('costs')})
  if(account.workRole==='Owner')items.push({name:names.contracts,icon:FileSignature,go:()=>navigate('contracts')})
  const showPlan=()=>{setError('');setSection('subscription')}
  if(account.workRole==='Owner')items.push({name:names.subscription,icon:Package,go:showPlan})
  const titles=['Đối soát chi phí lao động','Tổng quan kỳ đối soát','Chi tiết theo nhân viên']
  return <Shell account={account} logout={()=>{if(canDiscard())logout()}} busy={busy} items={items} current={names[section]}>
      {section!=='subscription'&&account.accessUntil&&account.daysLeft!=null&&account.daysLeft<=7&&<p className={'expiry'+(account.daysLeft<=3?' urgent':'')} role="status" style={{marginBottom:16}}>
        {account.company} · {roleNames[account.workRole]} · Gói {account.plan} · Dùng đến hết ngày {account.accessUntil.split('-').reverse().join('/')} (giờ Việt Nam)
        <strong> · {account.daysLeft===0?'Hết hạn hôm nay':'Còn '+account.daysLeft+' ngày'} · {account.workRole==='Owner'
          ?<button type="button" className="link" disabled={busy} onClick={showPlan}>Mua gói / Gia hạn</button>
          :'Liên hệ Chủ doanh nghiệp để gia hạn.'}</strong>
      </p>}
      {error&&<aside role="alert" tabIndex={-1} ref={errorBox}>{error}</aside>}
      {section==='subscription'?<Subscription account={account}/>:section==='home'?loaded?<Overview catalog={catalog} role={account.workRole} disabled={busy} refresh={()=>void task(refresh)}
        upload={prepare?input:undefined} approve={showApproval} payable={showPayable} history={()=>navigate('history')}/>:
        <article className="home-empty" role="status">{busy?'Đang tải tổng quan…':<button onClick={()=>void task(refresh)}>Tải lại tổng quan</button>}</article>
      :section==='payables'?<Payables account={account} initialRunId={payableId} disabled={busy}
        task={task} refreshCatalog={refresh} openRun={loadRun} openApproval={showApproval}/>:
      section==='approval'?<Approvals key={approvalId} account={account} runs={catalog.runs} initialId={approvalId}
        task={task} refresh={refresh} disabled={busy} open={loadRun} openPayable={showPayable}/>:section==='contracts'?<>
        <h1>Hợp đồng nhà thầu</h1>
        <Contracts catalog={catalog} task={task} refresh={refresh} initialVendor={vendorId} disabled={busy}/>
      </>:section==='costs'?<>
        <h1>Chi phí theo tháng</h1>
        <p>So sánh bảng công với bảng kê theo phiên mới nhất của mỗi nhà thầu.</p>
        <CostDashboard {...threshold} runs={catalog.runs} disabled={busy} open={loadRun}/>
      </>:section==='history'?<><h1>Lịch sử đối soát</h1><p>Mỗi lần đối soát lưu một phiên bản riêng theo nhà thầu và kỳ.</p>
        <article className="results"><RunList runs={catalog.runs} approval={showApproval} userId={account.userId} task={task} open={loadRun} disabled={busy}/></article>
      </>:<>
      <section className="title"><div><small>{demoFiles?'CÓ DỮ LIỆU MẪU':'QUẢN LÝ NHÀ THẦU'}</small><h1>{titles[view]}</h1>
      <p>{view===0?'So sánh giờ công, tăng ca và số tiền của một nhà thầu trong cùng kỳ.':
        [vendor.trim(),period,files.map(f=>f?.sheet.name).join('  /  ')].filter(Boolean).join(' · ')}</p></div>
      {view===0?<button disabled={busy} onClick={demo}><FlaskConical/>Thử dữ liệu mẫu</button>:
        <button className="primary" disabled={busy} onClick={()=>download(result)}><Download/>Xuất tất cả</button>}</section>
      {version>0&&<div className="saved">Đã lưu · Phiên bản #{version} · {vendor} · {period}
        <button className="link" disabled={busy} onClick={()=>showApproval(runId)}>Xem phê duyệt <ArrowRight/></button></div>}
      {view===0?<><div className="meta">
        <label>Nhà thầu<select value={vendorId} disabled={busy || demoFiles} onChange={e=>{
            reset(files);setVendorId(e.target.value);setVendor(catalog.vendors.find(v=>v.vendorId===e.target.value)?.name??'')
          }}>
            <option value="">{demoFiles?'Nhà thầu mẫu':catalog.vendors.length?'Chọn nhà thầu':'Chưa có nhà thầu'}</option>
            {catalog.vendors.map(v=><option key={v.vendorId} value={v.vendorId}>{v.code} · {v.name}</option>)}
          </select></label>
        <label>Kỳ đối soát<input type="month" disabled={busy||demoFiles} value={period} onChange={e=>{reset(files);setPeriod(e.target.value)}}/></label>
      </div>
      {loaded&&!demoFiles&&!catalog.vendors.length&&<p><AdminContact/> để thêm nhà thầu trước khi đối soát.</p>}
      {locked&&current&&<aside role="alert">
        {current.state==='Confirmed'?'Kỳ đã xác nhận. Cần trả về trước khi lập phiên mới.':'Kỳ đã khóa sau khi duyệt.'}
        <button className="link" disabled={busy} onClick={()=>showApproval(current.runId)}>Xem phê duyệt</button>
      </aside>}
      {vendorId&&period&&!demoFiles&&<PriceNotice contract={contract}/>}
      {!demoFiles&&periodCheck.warnings.length>0&&<section className="preflight-card" role="status" aria-label="Cảnh báo kỳ đối soát">
        <div className="preflight-head">
          <strong><TriangleAlert aria-hidden="true"/>Kiểm tra kỳ đối soát trước khi lưu</strong>
          {periodCheck.suggestedPeriod&&<button type="button" className="link" disabled={busy}
            onClick={()=>{reset(files);setPeriod(periodCheck.suggestedPeriod!)}}>
            Đổi sang kỳ {monthLabel(periodCheck.suggestedPeriod+'-01')}
          </button>}
        </div>
        <ul>{periodCheck.warnings.map((w,i)=><li key={w.code+'-'+i} className={w.severity}>{w.message}</li>)}</ul>
      </section>}
      {!demoFiles&&payloadStatus&&payloadStatus.level!=='ok'&&(
        payloadBlocked
          ?<aside role="alert" style={{marginTop:12}}>{payloadStatus.message}</aside>
          :<p className="preflight-size" role="status"><TriangleAlert aria-hidden="true"/>{payloadStatus.message}</p>
      )}
      <p style={{marginTop:12}}>{demoFiles?'Dữ liệu mẫu không được lưu.':'Khi đối soát, hệ thống lưu mã nhân viên, giờ công, OT, số tiền và kết quả theo kỳ. Quản trị viên cần ghi lý do để xem chi tiết. Sau khi hết hạn, dữ liệu được giữ tối thiểu 90 ngày và chỉ xóa khi quản trị viên duyệt.'}</p>
      <div className="grid">{labels.map((label,i)=>{
        const f=files[i],sample=samples[i]
        return <article key={i}>
          <div className="line"><h2><b>0{i+1}</b>{label}</h2>
          <button className="link" disabled={busy} onClick={()=>task(async()=>{
            const {save,workbook}=await import('./excel.ts')
            if(contract) await save(workbook('Mẫu',templateHeaders(i===1),[]),i?'Bang-ke-hop-dong.xlsx':'Bang-cong-hop-dong.xlsx')
            else await save(workbook('Mẫu',sample.headers,sample.rows.map(r=>r.cells)),sample.name)
          })}><Download/>{contract?'Tải mẫu hợp đồng':'Tải mẫu'}</button></div>
          <label className="upload">
            <input type="file" aria-label={label} disabled={busy} accept=".xlsx" onChange={e=>{
              const file=e.target.files?.[0];e.target.value='';if(file)upload(i,file)
            }}/>
            {f?<FileSpreadsheet/>:<UploadCloud/>}
            <strong>{f?f.sheet.name:'Chọn file Excel'}</strong>
            <span>{f?f.sheet.rows.length+' dòng · Nhấn để đổi file':'.xlsx  ·  Tối đa 5 MB'}</span>
          </label>
          {f&&<div className="mapping">{templateHeaders(i===1).map((field,k)=><label key={k}>{field}{k>=3?' · tùy chọn':''}
            <select value={f.map[k]} disabled={busy} onChange={e=>replace(i,{...f,map:f.map.map((v,j)=>j===k?Number(e.target.value):v)})}>
              <option value={-1}>{k>=3?'Bỏ qua':'Chọn cột'}</option>
              {f.sheet.headers.map((h,j)=><option key={j} value={j}>{j+1}. {h}</option>)}
            </select></label>)}</div>}
        </article>
      })}</div>
      {validation?.invalid&&<aside role="alert" className="upload-error">{validation.invalid}</aside>}
      <section className="actions"><p>Sheet đầu tiên · Tiêu đề dòng 1 · Mỗi mã một dòng tổng hợp</p>
        <div className="buttons"><button disabled={busy} onClick={()=>{if(!canDiscard())return;setVendorId('');setVendor('');setPeriod('');reset([null,null])}}><RotateCcw/>Làm mới</button>
        <button className="primary" disabled={busy||!ready||locked||payloadBlocked||(!demoFiles&&(!vendorId||!period))} onClick={()=>run(files,demoFiles)}>{busy?'Đang xử lý…':demoFiles?'Đối soát mẫu':'Đối soát và lưu'}<ArrowRight/></button></div>
      </section>
      <article className="guide"><h2>Chuẩn bị bảng dữ liệu</h2>
        <p>1. Dùng cùng mã nhân viên ở cả hai file. Lưu mã dạng văn bản để giữ số 0 đầu.</p>
        <p>2. Nhập giờ dạng số thập phân, tối đa 2 chữ số sau dấu phẩy. Nhập 0 nếu không tăng ca.</p>
        <p>3. Dán giá trị thay cho công thức. Tiền và đơn giá nhập bằng số nguyên đồng. Thiếu đơn giá sẽ được đánh dấu khi có hợp đồng.</p>
        <p>4. Giờ lễ tách khỏi thường và tăng ca. Giờ đêm là phần đã làm trong ba nhóm này. Bỏ qua cột giờ lễ hoặc đêm tương ứng 0 giờ.</p>
      </article></>:view===1?<section className="overview">
        {version>0&&<PriceReview review={review} rows={result}/>}
        {version>0&&<h2 style={{marginTop:24}}>Đối chiếu hai file gốc</h2>}
        <div className="metrics">{['Tổng mã','Khớp','Cần xác minh','Chênh lệch ròng (đ)'].map((label,i)=>{
          const value=[result.length,stats.counts[0],result.length-stats.counts[0],stats.paired?stats.net.toLocaleString('vi-VN'):'—'][i]
          const body=<><span>{label}</span><strong>{value}</strong></>
          return i===3?<article key={label}>{body}</article>:
            <button key={label} onClick={()=>inspect([-1,0,-2][i])}>{body}<ArrowRight/></button>
        })}</div>
        <div className="grid">
          <article><h2>Phân loại theo mã</h2>
            {statuses.map((label,i)=><button className="category" key={label} onClick={()=>inspect(i)}>
              {label}<meter min={0} max={result.length} value={stats.counts[i]}/>{stats.counts[i]}<ArrowRight/></button>)}
          </article>
          <article className="totals"><h2>Chênh lệch số tiền</h2>
          {stats.paired?<><div>Bảng kê cao hơn<strong>+{stats.higher.toLocaleString('vi-VN')} đ</strong></div>
            <div>Bảng kê thấp hơn<strong>{stats.lower?'−':''}{stats.lower.toLocaleString('vi-VN')} đ</strong></div>
            <p>Chỉ tính {stats.paired} mã ghép được 1–1. Chênh lệch ròng bằng tiền bảng kê trừ tiền bảng công.</p></>:
            <p>{money||(fromArchive&&result.some(r=>[...r.a,...r.b].some(x=>x.amount!==null)))?'Không có mã ghép được 1–1 để so tiền.':'Cần cột tiền ở cả hai file để so tiền trực tiếp.'}</p>}
            <button className="primary" onClick={()=>inspect(-2)}>Xem các mã cần xác minh<ArrowRight/></button>
          </article>
        </div>
      </section>:<>
        <article className="results">
          <div className="tools"><label className="search"><Search/><input placeholder="Tìm mã nhân viên" aria-label="Tìm mã nhân viên" value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}}/></label>
          <select aria-label="Lọc trạng thái" value={filter} onChange={e=>{setFilter(Number(e.target.value));setPage(0)}}>
          <option value={-1}>Tất cả trạng thái</option><option value={-2}>Cần xác minh</option>{statuses.map((s,k)=><option key={s} value={k}>{s}</option>)}</select>
          <button disabled={busy||!shown.length} onClick={()=>download(shown)}><Download/>Xuất {shown.length} mã đang lọc</button></div>
          <p className="hint">{shown.length?'Chọn mã nhân viên để xem từng dòng Excel.':'Không có mã phù hợp với bộ lọc.'}</p>
          <div className="scroll" role="region" aria-label="Chi tiết theo nhân viên" tabIndex={0}><table><thead><tr>{['Mã nhân viên','Trạng thái','Giờ công / kê','OT công / kê','Tiền công','Tiền kê','Lệch (đ)','Dòng công / kê'].map(v=><th key={v}>{v}</th>)}</tr></thead>
          <tbody>{shown.slice(page*50,page*50+50).map(({id,x,y,status,a,b,delta,reason})=>
            <React.Fragment key={id}><tr><td><button className="link" aria-expanded={expanded===id} onClick={()=>setExpanded(expanded===id?'':id)}>{id} {expanded===id?'−':'+'}</button></td><td><em className={status?'warn':'ok'}>{statuses[status]}</em>{reason&&<div>{reason}</div>}</td>
            <td>{fmt(x?.hours)} / {fmt(y?.hours)}</td><td>{fmt(x?.ot)} / {fmt(y?.ot)}</td>
            <td>{fmt(x?.amount)}</td><td>{fmt(y?.amount)}</td><td>{delta!=null&&delta>0?'+':''}{fmt(delta)}</td>
            <td>{a.map(v=>v.row).join(', ')||'—'} / {b.map(v=>v.row).join(', ')||'—'}</td></tr>
            {expanded===id&&<tr><td colSpan={8} className="detail">
              {[a,b].map((list,i)=><section key={i}><strong>{labels[i]}</strong>
                {list.length?list.map(r=><p key={r.row}>Dòng {r.row} · {fmt(r.hours)} giờ thường · {fmt(r.ot)} giờ tăng ca {extraText(r)&&' · '+extraText(r)} · {fmt(r.amount)} đ</p>):<p>Không có dòng tương ứng</p>}
              </section>)}
            </td></tr>}</React.Fragment>)}</tbody></table></div>
          <div className="tools"><span>{shown.length} mã {pages>1&&'· Trang '+(page+1)+'/'+pages}</span>
          {pages>1&&<><button disabled={!page} onClick={()=>setPage(page-1)}>Trước</button><button disabled={page+1>=pages} onClick={()=>setPage(page+1)}>Sau</button></>}</div>
        </article>
      </>}</>}
  </Shell>
}
const root=document.getElementById('root')!
const guide=guides.find(item=>item.path===location.pathname)
const content=guide?<Landing guide={guide}/>:(
  <AuthGate>{(account,logout)=>account.role==='Admin'?<Admin logout={logout} account={account}/>:
    account.renewalOnly?<Renewal account={account} logout={logout}/>:<App account={account} logout={logout}/>}</AuthGate>
)
if(root.firstElementChild&&location.hash!=='#dang-nhap')hydrateRoot(root,content)
else createRoot(root).render(content)
