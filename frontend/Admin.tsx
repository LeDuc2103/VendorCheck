import {roleNames,type WorkRole} from './approval.ts'
import {PaymentHistory,Timeline} from './Approvals.tsx'
import {useEffect,useState,type FormEvent} from 'react'
import {Building2,Users,BriefcaseBusiness,Files,History,Plus,Package,Archive,ChartColumn,FileSignature,Wallet} from 'lucide-react'
import {Contracts,PriceReview} from './Contracts.tsx'
import {extraText} from './check.ts'
import {request,fromHistory,type Catalog,type RunDetail,type OtpMethod,type OtpSent} from './api.ts'
import {CostDashboard,useCostThreshold} from './CostDashboard.tsx'
import type {RunRef} from './costs.ts'
import {Payables} from './Payables.tsx'
import {RunList} from './RunList.tsx'
import type {Account} from './Auth.tsx'
import {Shell} from './Shell.tsx'
import {SubscriptionAdmin} from './SubscriptionAdmin.tsx'
import {Inbox} from 'lucide-react'
import {TrialsAdmin} from './TrialsAdmin.tsx'
import './admin.css'

type Plan={name:string,users:number|null,vendors:number|null}
type Company={plan:string,purgeAfter:string|null,revision:number,tenantId:string,name:string,accessUntil:string|null,isBlocked:boolean}
type Client={workRole:WorkRole,tenantId:string,userId:string,email:string,phone:string|null,isBlocked:boolean,mustChangePassword:boolean}
type EventRow={eventId:string,tenantId:string,targetId:string,createdAt:string,action:string,reason:string|null}
type Dashboard={methods:OtpMethod[],plans:Plan[],companies:Company[],users:Client[],today:string,events:EventRow[],newTrials?:number}
type Credential={email:string,password:string}
const tabs=['Doanh nghiệp','Tài khoản','Nhà thầu','Đối soát','Nhật ký','Gói dịch vụ','Lưu trữ','Chi phí','Hợp đồng','Công nợ','Khách tiềm năng']
const icons=[Building2,Users,BriefcaseBusiness,Files,History,Package,Archive,ChartColumn,FileSignature,Wallet,Inbox]
const date=(value:string|null)=>value?value.split('-').reverse().join('/'):'Chưa đặt hạn'

function RoleOptions(){
  return <>{Object.entries(roleNames).map(([key,name])=><option key={key} value={key}>{name}</option>)}</>
}

function PhoneField({value}:{value?:string|null}){
  return <label>Số điện thoại nhận OTP
    <input name="phone" type="tel" required autoComplete="off" maxLength={32} defaultValue={value??''}
      placeholder="09xx xxx xxx hoặc +84…"/>
  </label>
}

function phoneValid(body:FormDataEntryValue|undefined|null){
  const phone=String(body??'').trim().replace(/[ .-]/g,'').replace(/^0/,'+84')
  return phone.startsWith('+84')?/^\+84[35789]\d{8}$/.test(phone):/^\+[1-9]\d{7,14}$/.test(phone)
}

export function Admin({logout,account}:{logout:()=>void,account:Account}){
  const {userId}=account
  const [data,setData]=useState<Dashboard>()
  const [selected,setSelected]=useState('')
  const threshold=useCostThreshold(selected)
  const [catalog,setCatalog]=useState<Catalog>({vendors:[],runs:[]})
  const [tab,setTab]=useState(0)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [issued,setIssued]=useState<Credential>()
  const [detail,setDetail]=useState<{run:RunRef,content?:RunDetail}>()
  const [deleting,setDeleting]=useState<string>()
  const [approval,setApproval]=useState<OtpSent>()
  const [editing,setEditing]=useState<string>()
  const [notice,setNotice]=useState('')
  const company=data?.companies.find(c=>c.tenantId===selected)
  const path='admin/companies/'+selected
  const clients=data?.users.filter(u=>u.tenantId===selected)??[]
  const plan=data?.plans.find(p=>p.name===company?.plan)
  const days=(c:Company)=>data&&c.accessUntil?(Date.parse(c.accessUntil)-Date.parse(data.today))/86400000:Infinity
  const expiring=data?.companies.filter(c=>!c.isBlocked&&days(c)>=0&&days(c)<=7).sort((a,b)=>days(a)-days(b))??[]
  const expired=data?.companies.filter(c=>days(c)<0 && c.purgeAfter)??[]
  function status(c:Company){
    return c.isBlocked?'Đã khóa':c.accessUntil && data && c.accessUntil<data.today?'Hết hạn':'Hoạt động'
  }
  async function task(action:()=>Promise<void>){
    if(busy) return
    setBusy(true);setError('');setNotice('')
    try{await action()}catch(e){setError(e instanceof Error?e.message:'Không thể thực hiện.')}
    finally{setBusy(false)}
  }
  async function refresh(id=selected){
    const next=await request<Dashboard>('admin')
    const target=next.companies.some(c=>c.tenantId===id)?id:next.companies[0]?.tenantId??''
    setData(next)
    if(target) {
      const nextCatalog=await request<Catalog>('admin/companies/'+target+'/data')
      setSelected(target);setCatalog(nextCatalog)
    }else{setSelected('');setCatalog({vendors:[],runs:[]})}
  }
  useEffect(()=>{void task(()=>refresh())},[])

  function navigate(index:number,id=selected){
    setDeleting(undefined);setApproval(undefined);setEditing(undefined);setDetail(undefined);setError('');setNotice('');setIssued(undefined)
    if(id===selected && (index===1 || index===2)) setTab(index)
    else void task(async()=>{await refresh(id);setTab(index)})
  }
  function mutate(url:string,body:object,message:string,confirmText?:string){
    if(confirmText && !window.confirm(confirmText)) return
    void task(async()=>{
      const result=await request<Partial<Credential>&{tenantId?:string}>(url,body)
      if(url.endsWith('/phone'))setEditing(undefined)
      if(result.password && result.email) setIssued({email:result.email,password:result.password})
      if(result.tenantId){setSelected(result.tenantId);setTab(1);setCatalog({vendors:[],runs:[]})}
      setNotice(message)
      await refresh(result.tenantId??selected)
    })
  }
  function purge(e:FormEvent<HTMLFormElement>,c:Company){
    e.preventDefault()
    const form=new FormData(e.currentTarget)
    const confirmation=String(form.get('confirmation'))
    if(confirmation!==c.name) return setError('Tên xác nhận không khớp.')
    const button=(e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement|null
    if(button?.name==='channel'){
      const channel=button.value
      void task(async()=>{
        const result=await request<OtpSent>('admin/companies/'+c.tenantId+'/purge-otp',
          {confirmation,channel,revision:c.revision})
        setApproval(result)
        setNotice('Đã gửi mã duyệt xóa đến '+result.destination+'. Mã có hiệu lực trong 5 phút.')
      })
      return
    }
    if(!approval)return
    if(!window.confirm('Xóa vĩnh viễn tài khoản, nhà thầu và dữ liệu của '+c.name+' ('+c.tenantId.slice(0,8)+')?')) return
    void task(async()=>{
      await request('admin/companies/'+c.tenantId+'/purge',{confirmation,code:form.get('code'),revision:c.revision,challengeId:approval.challengeId})
      setDeleting(undefined);setNotice('Đã xóa dữ liệu doanh nghiệp và ghi nhật ký.')
      await refresh()
    })
  }
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const body=Object.fromEntries(new FormData(e.currentTarget))
    if(tab===0) mutate('admin/companies',body,'Đã tạo doanh nghiệp. Hãy cấp tài khoản đầu tiên.')
    if(tab===1){
      if(!phoneValid(body.phone))return setError('Nhập số di động Việt Nam có 10 chữ số hoặc số quốc tế bắt đầu bằng +.')
      mutate(path+'/users',body,'Đã cấp tài khoản.')
    }
    if(tab===2) mutate(path+'/vendors',body,'Đã thêm nhà thầu.')
    if(tab===3 && detail) void task(async()=>{
      const content=await request<RunDetail>(path+'/runs/'+detail.run.runId+'?includeContract=true',body)
      setDetail({run:detail.run,content})
      setData(await request<Dashboard>('admin'))
    })
  }
  const trial=data?new Date(Date.parse(data.today)+13*86400000).toISOString().slice(0,10):''
  const scope=(tab>0&&tab<4)||tab===7||tab===8||tab===9
  const items=tabs.map((name,index)=>({name,icon:icons[index],go:()=>navigate(index),quick:[0,1,2,4].includes(index),
    group:index===0?'Quản trị':index===3?'Theo dõi':index===7?'Nghiệp vụ':index===10?'Tư vấn':undefined}))
  return <Shell account={account} busy={busy} items={items} current={tabs[tab]} logout={logout}>
      <div className="line"><div><small>QUẢN TRỊ HỆ THỐNG</small><h1>{tabs[tab]}</h1></div>
      {scope && data?.companies.length?<label className="picker">Doanh nghiệp
        <select value={selected} disabled={busy} onChange={e=>navigate(tab,e.target.value)}>
          {data.companies.map(c=><option key={c.tenantId} value={c.tenantId}>{c.name} · {c.tenantId.slice(0,8)}</option>)}
        </select></label>:null}</div>
      {busy && <p role="status">Đang xử lý…</p>}
      {error && <aside role="alert">{error}</aside>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {issued&&<article className="issued"><h2>Mật khẩu tạm · {issued.email}</h2>
        <p>Lưu và gửi riêng cho khách. Sau khi đóng, bạn cần cấp lại nếu chưa lưu.</p>
        <input aria-label="Mật khẩu tạm" readOnly onFocus={e=>e.target.select()} value={issued.password}/>
        <button onClick={()=>setIssued(undefined)}>Đã lưu, đóng</button></article>}
      {data && <fieldset disabled={busy || !!issued}>
        {tab===10&&<TrialsAdmin task={task} accounts={id=>navigate(1,id)}
          grant={(url,body)=>mutate(url,body,'Đã cấp Trial 14 ngày. Lưu mật khẩu tạm và gửi riêng cho chủ doanh nghiệp.')}/>}
        {tab===0&&<>
          {!!data.newTrials&&<button className="notice trial-notice" onClick={()=>navigate(10)}>
            <Inbox/>{data.newTrials} yêu cầu tư vấn và dùng thử mới · Xem danh sách</button>}
          <div className="counters">{[
            ['Doanh nghiệp',data.companies.length],['Đang hoạt động',data.companies.filter(c=>status(c)==='Hoạt động').length],
            ['Khóa hoặc hết hạn',data.companies.filter(c=>status(c)!=='Hoạt động').length],['Tài khoản khách',data.users.length]
          ].map(([title,value])=><article key={title}><span>{title}</span><strong>{value}</strong></article>)}</div>
          {expiring.length>0&&<div role="status" className={'expiry'+(days(expiring[0])<=3?' urgent':'')}>
            <strong>{expiring.length} doanh nghiệp sắp hết hạn</strong>
            {expiring.map(c=><div key={c.tenantId}>{c.name} · {c.plan} · {days(c)===0?'Hôm nay':'Còn '+days(c)+' ngày'} ({date(c.accessUntil)})</div>)}
          </div>}
          <article><h2>Thêm doanh nghiệp</h2><form onSubmit={submit}>
            <label>Tên doanh nghiệp<input name="name" required maxLength={200} placeholder="Tên công ty"/></label>
            <label>Gói dịch vụ<select name="plan">{data.plans.map(p=><option key={p.name}>{p.name}</option>)}</select></label>
            <label>Hạn sử dụng · mặc định 14 ngày<input name="accessUntil" type="date" required min={data.today} defaultValue={trial}/></label>
            <button className="primary"><Plus/>Tạo doanh nghiệp</button>
          </form></article>
          <article><h2>Quyền sử dụng</h2><p>Hết hạn sau 23:59 ngày đã chọn, theo giờ Việt Nam. Đổi hạn hoặc khóa sẽ kết thúc các phiên đang mở.</p>
          {!data.companies.length?<p className="empty">Tạo doanh nghiệp đầu tiên để bắt đầu cấp tài khoản.</p>:
          <div className="scroll"><table className="company-table"><thead><tr><th>Doanh nghiệp</th><th>Trạng thái</th><th>Hạn sử dụng</th><th>Thao tác</th></tr></thead>
          <tbody>{data.companies.map(c=>{
            const url='admin/companies/'+c.tenantId+'/access'
            return <tr key={c.tenantId}><td><strong>{c.name}</strong><div>{c.plan} · {c.tenantId.slice(0,8)}</div></td>
              <td><em className={status(c)==='Hoạt động'?'ok':'warn'}>{status(c)}</em></td>
              <td><form key={c.accessUntil} onSubmit={e=>{
                e.preventDefault()
                mutate(url,{revision:c.revision,accessUntil:new FormData(e.currentTarget).get('accessUntil')},'Đã cập nhật hạn sử dụng.','Đổi hạn của '+c.name+' và yêu cầu đăng nhập lại?')
              }}><input name="accessUntil" type="date" aria-label={'Hạn của '+c.name} required defaultValue={c.accessUntil??''}/>
              <button>Lưu hạn</button></form></td>
              <td><div className="buttons"><button onClick={()=>navigate(1,c.tenantId)}>Tài khoản</button>
                <button className={c.isBlocked?'':'danger'} onClick={()=>mutate(url,{revision:c.revision,blocked:!c.isBlocked},'Đã cập nhật quyền.',
                  (c.isBlocked?'Mở khóa ':'Khóa mọi tài khoản của ')+c.name+'?')}>{c.isBlocked?'Mở khóa':'Khóa'}</button></div></td></tr>
          })}</tbody></table></div>}</article>
        </>}
        {scope && !company && <article>Hãy tạo doanh nghiệp trước khi tiếp tục.</article>}
        {scope && company&&<div key={selected}>
          <p>{company.name} · Gói {company.plan} · {status(company)} · Sử dụng đến {date(company.accessUntil)}</p>
          {tab===1&&<>
            <article><h2>Cấp tài khoản khách</h2><p>Đang hoạt động · {clients.filter(u=>!u.isBlocked).length} / {plan?.users??'không giới hạn'}</p><form onSubmit={submit} key={clients.length}>
              <label>Email đăng nhập và nhận OTP<input name="email" type="email" required maxLength={254} placeholder="khach@congty.vn"/></label>
              <PhoneField/>
              <label>Vai trò<select name="workRole" defaultValue={clients.length?'Reconciler':'Owner'}><RoleOptions/></select></label>
              <button className="primary"><Plus/>Cấp tài khoản</button>
            </form></article>
            <article><h2>Tài khoản trong doanh nghiệp</h2>
              <p>Cần hai tài khoản để duyệt. Với gói Trial, nhân viên đối soát lập và xác nhận, chủ doanh nghiệp duyệt và ghi nhận thanh toán.</p>
              {!clients.length?<p className="empty">Chưa có tài khoản.</p>:clients.map(u=><div className="record" key={u.userId}>
                <div><strong>{u.email}</strong><p>{u.phone??'Chưa có số điện thoại'} · {u.isBlocked?'Đã khóa':u.mustChangePassword?'Chờ đổi mật khẩu':status(company)}</p></div>
                <label>Vai trò<select value={u.workRole} aria-label={'Vai trò của '+u.email} onChange={e=>{
                  const workRole=e.target.value as WorkRole
                  mutate('admin/users/'+u.userId+'/work-role',{workRole},'Đã đổi vai trò. Tài khoản cần đăng nhập lại.',
                    'Đổi vai trò của '+u.email+' từ '+roleNames[u.workRole]+' sang '+roleNames[workRole]+' và ngắt phiên đăng nhập?')
                }}><RoleOptions/></select></label>
                {editing===u.userId?<form className="edit-phone" onSubmit={e=>{
                  e.preventDefault()
                  const phone=new FormData(e.currentTarget).get('phone')
                  if(!phoneValid(phone))return setError('Kiểm tra số di động. Dùng dạng 09xx xxx xxx hoặc +84…')
                  mutate('admin/users/'+u.userId+'/phone',{phone},'Đã lưu số điện thoại.',
                    'Xác nhận số nhận OTP cho '+u.email+' là '+phone+'? Nếu đổi số, khách sẽ phải đăng nhập lại.')
                }}>
                  <PhoneField value={u.phone}/><button className="primary">Lưu số</button>
                  <button type="button" onClick={()=>setEditing(undefined)}>Hủy</button>
                </form>:<div className="buttons">
                <button onClick={()=>setEditing(u.userId)}>{u.phone?'Đổi số':'Thêm số'}</button>
                <button onClick={()=>mutate('admin/users/'+u.userId+'/reset',{},'Đã cấp lại mật khẩu.','Thay mật khẩu và ngắt phiên của '+u.email+'?')}>Cấp lại mật khẩu</button>
                <button className={u.isBlocked?'':'danger'} onClick={()=>mutate('admin/users/'+u.userId+(u.isBlocked?'/unblock':'/block'),{},
                  'Đã cập nhật tài khoản.',(u.isBlocked?'Mở khóa ':'Khóa ')+u.email+'?')}>{u.isBlocked?'Mở khóa':'Khóa'}</button></div>}
              </div>)}
            </article>
          </>}
          {tab===2&&<>
            <article><h2>Thêm nhà thầu</h2><p>Đang hoạt động · {catalog.vendors.filter(v=>!v.isArchived).length} / {plan?.vendors??'không giới hạn'}</p><form onSubmit={submit} key={catalog.vendors.length}>
              <label>Mã nhà thầu<input name="code" maxLength={64} required/></label>
              <label>Tên nhà thầu<input name="name" maxLength={200} required/></label>
              <button className="primary"><Plus/>Thêm nhà thầu</button>
            </form></article>
            <article><h2>Danh sách nhà thầu</h2>
              {!catalog.vendors.length?<p className="empty">Chưa có nhà thầu.</p>:catalog.vendors.map(v=><div className="record" key={v.vendorId}>
                <strong>{v.code} · {v.name}</strong>
                <button onClick={()=>mutate(path+'/vendors/'+v.vendorId+(v.isArchived?'/restore':'/archive'),{},
                  'Đã cập nhật nhà thầu.')}>{v.isArchived?'Kích hoạt lại':'Ngừng sử dụng'}</button>
              </div>)}
            </article>
          </>}
          {tab===9&&<Payables adminPath={path} companyName={company.name} userId={userId} disabled={busy} task={task}
            openRun={run=>{setDetail({run});setTab(3)}}/>}
          {tab===8&&<Contracts catalog={catalog} adminPath={path} refresh={refresh} disabled={busy} task={task}/>}
          {tab===7&&<CostDashboard {...threshold} runs={catalog.runs} adminPath={path} disabled={busy}
            open={run=>{setDetail({run});setTab(3)}}/>}
          {tab===3&&<article>
            {!detail?<><h2>Các phiên đối soát</h2><p>Mỗi lần mở chi tiết cần lý do và được ghi nhật ký.</p>
              <RunList runs={catalog.runs} userId={userId} adminPath={path} task={task} disabled={busy} open={run=>setDetail({run})}/></>:
              <><div className="line"><h2>{detail.run.vendor} · {detail.run.month.slice(0,7)} · #{detail.run.version}</h2>
                <button onClick={()=>setDetail(undefined)}>Quay lại</button></div>
                {!detail.content?<form onSubmit={submit}><label>Lý do xem chi tiết
                  <input name="reason" placeholder="Ví dụ, hỗ trợ theo yêu cầu của khách" minLength={5} maxLength={300} required/></label>
                  <button className="primary">Ghi nhật ký và mở</button></form>:
                  <><Timeline events={detail.content.events}/>
                    <PaymentHistory payments={detail.content.payments}/>
                    <PriceReview review={detail.content.review} rows={fromHistory(detail.content.rows)}/>
                  <div className="scroll"><table className="source-pricing"><thead><tr><th>Nguồn</th><th>Dòng</th><th>Mã nhân viên</th><th>Giờ</th><th>OT</th><th>Giờ lễ, đêm và đơn giá</th><th>Tiền (đ)</th></tr></thead>
                    <tbody>{detail.content.rows.map(r=><tr key={r.source+r.rowNumber}><td>{r.source==='factory'?'Bảng công':'Bảng kê'}</td>
                      <td>{r.rowNumber}</td><td>{r.workerCode}</td><td>{r.hours}</td><td>{r.ot}</td><td>{extraText(r)||'—'}</td><td>{r.amount?.toLocaleString('vi-VN')??'—'}</td></tr>)}</tbody>
                  </table></div></>}
              </>}
          </article>}
        </div>}
        {tab===5&&<>
          <SubscriptionAdmin companies={data.companies} plans={data.plans} today={data.today}/>
          <article><h2>Gói của từng doanh nghiệp</h2>
            <p>Chỉ tính mục đang hoạt động. Hạ gói giữ nguyên dữ liệu. Khi đạt giới hạn, cần khóa hoặc ngừng một mục trước khi thêm hay kích hoạt lại.</p>
            {!data.companies.length&&<p className="empty">Chưa có doanh nghiệp.</p>}
            {data.companies.map(c=><div key={c.tenantId} className="record plan-access">
              <div><strong>{c.name} · {c.plan}</strong><p>{c.tenantId.slice(0,8)} · {date(c.accessUntil)} · {status(c)}
                {!c.isBlocked&&days(c)>=0&&days(c)<=7?' · Còn '+days(c)+' ngày':''}</p></div>
              <form key={c.revision} onSubmit={e=>{
                e.preventDefault()
                const accessUntil=String(new FormData(e.currentTarget).get('accessUntil'))
                if(accessUntil===c.accessUntil)return
                mutate('admin/companies/'+c.tenantId+'/access',{revision:c.revision,accessUntil},'Đã cập nhật hạn sử dụng.',
                  'Đặt hạn '+c.name+' đến '+date(accessUntil)+'? Các phiên sẽ kết thúc và mã QR đang chờ cần được lập lại.')
              }}>
                <label>Hạn sử dụng<input name="accessUntil" type="date" required min="2000-01-01" max="9998-12-31" defaultValue={c.accessUntil??''}/></label>
                <button>Cập nhật hạn</button>
              </form>
              <form key={c.plan} onSubmit={e=>{
                e.preventDefault()
                const name=String(new FormData(e.currentTarget).get('plan'))
                if(name===c.plan) return
                mutate('admin/companies/'+c.tenantId+'/access',{revision:c.revision,plan:name},'Đã đổi gói. Hạn sử dụng được giữ nguyên.',
                  'Đổi '+c.name+' sang '+name+' và yêu cầu đăng nhập lại?')
              }}>
                <label>Gói dịch vụ<select name="plan" aria-label={'Gói của '+c.name} defaultValue={c.plan}>
                  {data.plans.map(p=><option key={p.name}>{p.name}</option>)}
                </select></label>
                <button className="primary">Đổi gói</button>
              </form>
            </div>)}
          </article>
        </>}
        {tab===6&&<article><h2>Dữ liệu sau khi hết hạn</h2>
          <p>Giữ ít nhất 90 ngày trọn vẹn rồi chờ duyệt. Gia hạn sẽ đưa doanh nghiệp khỏi danh sách. Khóa thủ công không bắt đầu thời hạn xóa.</p>
          <p>Khi duyệt, hệ thống xóa tài khoản khách, nhà thầu, dữ liệu đối soát và tên doanh nghiệp. Nhật ký giữ mã định danh và hành động, bỏ nội dung lý do. Bản sao lưu mã hóa có thể còn dữ liệu đến kỳ dọn bản sao.</p>
          {!expired.length&&<p className="empty">Không có doanh nghiệp hết hạn.</p>}
          {expired.map(c=><div key={c.tenantId} className="record">
            <div><strong>{c.name} · {c.tenantId.slice(0,8)}</strong><p>Hết hạn {date(c.accessUntil)} · Có thể duyệt từ {date(c.purgeAfter)}</p></div>
            {!c.purgeAfter || c.purgeAfter>data.today?<em className="ok">Đang lưu giữ</em>:deleting===c.tenantId?
              <form onSubmit={e=>purge(e,c)}>
                <label>Nhập chính xác tên doanh nghiệp<input name="confirmation" required maxLength={200}/></label>
                {!data.methods.length&&<p>Chạy otp.bat trên máy chủ để cấu hình kênh gửi mã rồi mở lại trang.</p>}
                {approval&&<label>Mã duyệt xóa<input key={approval.challengeId} name="code" required maxLength={6} pattern="[0-9]{6}" inputMode="numeric" autoComplete="one-time-code"/></label>}
                {approval&&<button className="danger">Xóa vĩnh viễn</button>}
                {data.methods.map(m=><button key={m.channel} name="channel" value={m.channel} formNoValidate={!!approval}>
                  {approval?'Gửi lại':'Gửi mã'} qua {m.channel==='email'?'email':'SMS'} · {m.destination}
                </button>)}
                <button type="button" onClick={()=>setDeleting(undefined)}>Hủy</button>
              </form>:<button className="danger" onClick={()=>{setDeleting(c.tenantId);setApproval(undefined);setNotice('');setError('')}}>Duyệt xóa</button>}
          </div>)}
        </article>}
        {tab===4&&<article><h2>100 thao tác quản trị gần nhất</h2>
          {!data.events.length?<p className="empty">Chưa có thao tác.</p>:data.events.map(e=><div className="record" key={e.eventId}>
            <div><strong>{e.action} · {data.companies.find(c=>c.tenantId===e.tenantId)?.name??'Đã xóa · '+e.tenantId.slice(0,8)}</strong>
              <p>{data.users.find(u=>u.userId===e.targetId)?.email??e.targetId.slice(0,8)} {e.reason&&'· '+e.reason}</p></div>
            <span>{new Date(e.createdAt).toLocaleString('vi-VN')}</span>
          </div>)}
        </article>}
      </fieldset>}
  </Shell>
}
