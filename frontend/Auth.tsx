import {useEffect, useState, type FormEvent, type ReactNode} from 'react'
import {ArrowRight, Eye, EyeOff, LockKeyhole, Mail, ShieldCheck, Smartphone} from 'lucide-react'
import {SignInHelp} from './AdminContact.tsx'
import {Landing} from './Landing.tsx'
import {Brand,Copyright} from './Shell.tsx'
import type {OtpMethod,OtpSent} from './api.ts'
import type {WorkRole} from './approval.ts'
import './auth.css'

export type Account = {renewalOnly?:boolean,workRole:WorkRole,userId:string, company:string, email:string, role:"Admin"|"Owner", accessUntil:string|null,plan:string,daysLeft:number|null}
type Options={methods:OtpMethod[],admin:boolean}
const api='/api/v1/auth/'
const unavailable='Không kết nối được dịch vụ đăng nhập. Vui lòng kiểm tra kết nối và thử lại.'

function send(action:string, data?:object){
  return fetch(api+action,{
    method:'POST', headers:{'Content-Type':'application/json','X-VendorCheck':'1'},
    body:JSON.stringify(data), signal:AbortSignal.timeout(22000)
  })
}

export function AuthGate({children}:{children:(account:Account, logout:()=>void)=>ReactNode}){
  const [account,setAccount]=useState<Account|null>()
  const [offline,setOffline]=useState(false)
  const [message,setMessage]=useState('')
  const [retry,setRetry]=useState(0)
  const [payment,setPayment]=useState('')
  const [login,setLogin]=useState(()=>location.hash==='#dang-nhap')
  useEffect(()=>{
    function navigate(){
      const show=location.hash==='#dang-nhap'
      setLogin(show)
      if(!show)setMessage('')
      if(show||location.hash==='#trang-chu')window.scrollTo(0,0)
    }
    window.addEventListener('hashchange',navigate)
    return ()=>window.removeEventListener('hashchange',navigate)
  },[])

  useEffect(()=>{
    const controller=new AbortController()
    let checking=false
    async function check(){
      if(checking) return
      checking=true
      try{
        const response=await fetch(api+'me',{cache:'no-store',
          signal:AbortSignal.any([controller.signal, AbortSignal.timeout(6000)])})
        if(!response.ok && response.status!==401) throw Error()
        const current:Account|null=response.ok?await response.json():null
        if(controller.signal.aborted) return
        if(account && !current) setMessage('Phiên đã hết hạn hoặc quyền truy cập đã thay đổi. Vui lòng đăng nhập lại.')
        if(!current||account?.userId!==current.userId)setPayment('')
        else if(account?.renewalOnly&&!current.renewalOnly&&current.accessUntil)
          setPayment('Đã gia hạn thành công. Gói '+current.plan+' dùng đến hết ngày '+current.accessUntil.split('-').reverse().join('/')+'.')
        if(account?.userId!==current?.userId || account===undefined || account?.daysLeft!==current?.daysLeft ||
          account?.plan!==current?.plan || account?.accessUntil!==current?.accessUntil ||
          account?.renewalOnly!==current?.renewalOnly || account?.workRole!==current?.workRole){
          setAccount(current)
        }
        setOffline(false)
      }catch{
        if(!controller.signal.aborted) setOffline(true)
      }finally{checking=false}
    }
    if(account===undefined || offline) void check()
    const timer=account || offline ? window.setInterval(check,10000) : undefined
    const channel=new BroadcastChannel('vendorcheck-session')
    channel.onmessage=check
    window.addEventListener('focus',check)
    return ()=>{
      controller.abort()
      window.clearInterval(timer)
      channel.close()
      window.removeEventListener('focus',check)
    }
  },[account,offline,retry])

  function change(next:Account|null){
    setAccount(next)
    setPayment('')
    setMessage('')
    const channel=new BroadcastChannel('vendorcheck-session')
    channel.postMessage('changed')
    channel.close()
  }

  async function logout(){
    try{
      const response=await send('logout')
      if(!response.ok) throw Error()
      change(null)
    }catch{setMessage('Chưa đăng xuất được. Hãy kiểm tra kết nối và thử lại.')}
  }

  if(!account&&!login&&!message)return <Landing/>
  return <>
    {offline?<div className="auth-state" role="alert"><p>{unavailable}</p>
      <button className="primary" onClick={()=>setRetry(n=>n+1)}>Thử lại</button></div>:
      account===undefined?<div className="auth-state" role="status">Đang kiểm tra phiên đăng nhập…</div>:
      account===null?<AuthForm onSignedIn={change} notice={message}/>:null}
    {account&&<div key={account.userId+account.workRole} hidden={offline}>
      {message&&<aside role="alert">{message}</aside>}
      {payment&&<div role="status" className="renewed-message">{payment}<button onClick={()=>setPayment('')}>Đóng</button></div>}
      {children(account,logout)}
    </div>}
  </>
}

function AuthForm({onSignedIn,notice}:{onSignedIn:(account:Account)=>void,notice:string}){
  const [options,setOptions]=useState<Options>()
  const [sent,setSent]=useState<OtpSent>()
  const [seconds,setSeconds]=useState(0)
  const [loginWait,setLoginWait]=useState(0)
  const [change,setChange]=useState(false)
  const [visible,setVisible]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState(notice)
  useEffect(()=>{
    if(!seconds&&!loginWait)return
    const timer=window.setTimeout(()=>{
      setSeconds(n=>Math.max(0,n-1))
      setLoginWait(n=>Math.max(0,n-1))
    },1000)
    return ()=>window.clearTimeout(timer)
  },[seconds,loginWait])

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    if(busy||loginWait) return
    const button=(event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement|null
    const channel=button?.name==='channel'?button.value:undefined
    if(options && !sent && !channel)return
    const fields=new FormData(event.currentTarget)
    const email=String(fields.get('email')).trim()
    const password=String(fields.get('password'))
    const newPassword=String(fields.get('newPassword')??'')
    if(change && newPassword!==fields.get('confirm')) return setError('Mật khẩu nhập lại chưa khớp.')
    if(change && (password===newPassword || !newPassword.trim())) return setError('Vui lòng chọn mật khẩu mới khác mật khẩu tạm.')
    setBusy(true)
    setError('')
    try{
      const response=await send('login',{email,password,newPassword:change?newPassword:undefined,channel,
        challengeId:channel?undefined:sent?.challengeId,code:sent&&!channel?String(fields.get('code')).trim():undefined})
      if(response.status===202){
        setVisible(false)
        if(!channel){setOptions(await response.json());return}
        const next:OtpSent=await response.json()
        setSent(next)
        setSeconds(next.retryAfter)
        return
      }
      if(response.status===428){setChange(true);setVisible(false);setOptions(undefined);setSent(undefined);return}
      if(response.ok){onSignedIn(await response.json());return}
      const wait=Number(response.headers.get('Retry-After'))
      if(response.status===429&&response.headers.get('X-VendorCheck-Limit')==='login'){
        setLoginWait(wait>0?wait:60)
        return
      }
      if(wait>0)setSeconds(wait)
      if(response.status===502)setSent(undefined)
      setError(({
        400:'Vui lòng kiểm tra lại thông tin đã nhập.',
        401:sent?'Mã sai, đã dùng hoặc hết hạn. Hãy kiểm tra lại hoặc yêu cầu gửi mã mới.':'Email hoặc mật khẩu chưa đúng.',
        403:'Tài khoản đã bị khóa hoặc doanh nghiệp đã hết hạn. Chỉ Chủ doanh nghiệp có thể đăng nhập để gia hạn.',
        409:'Tài khoản vừa thay đổi. Vui lòng đăng nhập lại.',
        429:wait>0?'Đã đạt giới hạn gửi mã. Vui lòng đợi để gửi lại.':'Bạn đã thử quá nhiều lần. Vui lòng đợi một phút.',
        502:'Chưa gửi được mã. Hãy thử lại sau hoặc yêu cầu hỗ trợ bên dưới.',
        503:'Kênh nhận mã chưa được cấu hình.'
      } as Record<number,string>)[response.status]??unavailable)
    }catch{setError(unavailable)}
    finally{setBusy(false)}
  }

  return <div className="auth">
    <section className="auth-cover">
      <a className="auth-home" href="#trang-chu" aria-label="Về trang chủ VendorCheck"><Brand/></a>
      <div className="auth-intro">
        <h2>Đối soát chi phí<br/><strong>lao động thuê ngoài</strong></h2>
        <p>Kiểm tra chênh lệch, duyệt từng kỳ và theo dõi công nợ nhà thầu tại một nơi.</p>
      </div>
      <Documents/>
      <div className="auth-privacy"><ShieldCheck/>Tệp Excel gốc được xử lý trên thiết bị của bạn.</div>
    </section>
    <main className="auth-panel">
      <form onSubmit={submit}>
        <div hidden={!!options}>
        <h1>{change?'Đặt mật khẩu mới':'Đăng nhập'}</h1>
        <p>{change?'Thay mật khẩu tạm để tiếp tục sử dụng VendorCheck.':'Dùng tài khoản doanh nghiệp để vào VendorCheck.'}</p>
        <label>Email
          <span><Mail/><input type="email" name="email" onChange={()=>setLoginWait(0)} readOnly={change||!!options} required autoComplete="username" maxLength={254} placeholder="ban@congty.vn"/></span>
        </label>
        <label>{change?'Mật khẩu tạm':'Mật khẩu'}
          <span><LockKeyhole/><input type={visible?'text':'password'} readOnly={!!options} name="password" required
            autoComplete="current-password" maxLength={128} placeholder="Nhập mật khẩu"/>
            <button type="button" aria-label={visible?'Ẩn mật khẩu':'Hiện mật khẩu'} onClick={()=>setVisible(!visible)}>
              {visible?<EyeOff/>:<Eye/>}
            </button>
          </span>
        </label>
        {change&&<label>Mật khẩu mới
          <span><LockKeyhole/><input type={visible?'text':'password'} readOnly={!!options} name="newPassword" required autoComplete="new-password"
            minLength={15} maxLength={128} placeholder="Tối thiểu 15 ký tự"/></span>
        </label>}
        {change&&<label>Nhập lại mật khẩu
          <span><LockKeyhole/><input type={visible?'text':'password'} readOnly={!!options} name="confirm" required autoComplete="new-password"
            maxLength={128} placeholder="Nhập lại mật khẩu"/></span>
        </label>}
        </div>
        {options && !sent && <>
          <h1>{options.methods.length?'Chọn cách nhận mã':'Chưa có kênh nhận mã'}</h1>
          {options.methods.length?<><p>Chọn nơi nhận mã OTP gồm 6 chữ số. Mã có hiệu lực trong 5 phút.</p>
            <div className="otp-methods">
              {options.methods.map(m=><button key={m.channel} name="channel" value={m.channel} disabled={busy||loginWait>0||seconds>0}>
                {m.channel==='email'?<Mail/>:<Smartphone/>}
                <span><strong>{m.channel==='email'?'Gửi mã qua email':'Gửi mã qua SMS'}</strong>{m.destination}</span>
                <ArrowRight/>
              </button>)}
            </div>
            {busy&&<p className="otp-help" role="status">Đang gửi mã…</p>}
            {seconds>0&&<p className="otp-help">Có thể gửi lại sau {seconds} giây.</p>}</>:
            options.admin?<p role="status">Trên máy chủ VendorCheck, chạy <strong>otp.bat</strong> để thêm email hoặc số điện thoại nhận OTP của quản trị viên. Sau đó quay lại đăng nhập.</p>:
            <p role="status">Hãy dùng liên kết hỗ trợ bên dưới để yêu cầu kiểm tra kênh nhận mã của tài khoản.</p>}
        </>}
        {sent&&<>
          <h1>Xác nhận đăng nhập</h1>
          <p role="status">Đã gửi mã qua {sent.channel==='email'?'email':'SMS'} đến <strong>{sent.destination}</strong>. Mã có hiệu lực trong 5 phút.</p>
          <label>Mã OTP gồm 6 chữ số
            <span><ShieldCheck/><input key={sent.challengeId} name="code" autoFocus required autoComplete="one-time-code"
              className="otp-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="000000"/></span>
          </label>
          <p className="otp-help">Chỉ dùng mã mới nhất. Không chia sẻ mã này với bất kỳ ai.</p>
        </>}
        {loginWait>0&&<div className="auth-error" role="status">Đã đạt giới hạn đăng nhập. Thử lại sau {loginWait} giây.</div>}
        {error&&<div className="auth-error" role="alert">{error}</div>}
        {(!options||sent)&&<button className="primary" type="submit" disabled={busy||loginWait>0}>{busy?'Đang xử lý…':sent?'Xác nhận':change?'Tiếp tục':'Đăng nhập'}<ArrowRight/></button>}
        {sent&&<div className="auth-switch">
          <button name="channel" value={sent.channel} formNoValidate disabled={busy||loginWait>0||seconds>0}>Gửi lại mã{seconds>0?' ('+seconds+'s)':''}</button>
          {options && options.methods.length>1&&<button type="button" disabled={busy} onClick={()=>{setError('');setSent(undefined)}}>Đổi kênh nhận</button>}
        </div>}
        {(change||options)&&<div className="auth-switch">
          <button type="button" disabled={busy} onClick={()=>{setChange(false);setOptions(undefined);setSent(undefined);setSeconds(0);setError('');setVisible(false)}}>Quay lại đăng nhập</button>
        </div>}
        <SignInHelp initial={!change&&!options}/>
      </form>
    </main>
    <Copyright/>
  </div>
}

function Documents(){
  return <svg className="auth-art" viewBox="0 0 480 234" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="sheet" x2=".9" y2="1"><stop stopColor="#fff"/><stop offset="1" stopColor="#d7ebf2"/></linearGradient>
      <linearGradient id="mint" x2=".8" y2="1"><stop stopColor="#47e8c4"/><stop offset="1" stopColor="#079d8d"/></linearGradient>
      <linearGradient id="area" x2="0" y2="1"><stop stopColor="#15bd9c" stopOpacity=".4"/><stop offset="1" stopColor="#15bd9c" stopOpacity="0"/></linearGradient>
      <pattern id="squares" width="26" height="26" patternUnits="userSpaceOnUse"><path d="M0 26V0H26" stroke="#b9ffff" strokeOpacity=".18"/></pattern>
    </defs>
    <rect y="4" width="480" height="228" fill="url(#squares)"/>
    <g stroke="#50d6c3" strokeOpacity=".62" strokeWidth="1.5" strokeDasharray="4 5">
      <path d="M27 45H363Q386 45 386 68V188H66V45"/><path d="M443 155V102H392"/>
    </g>
    {[[27,45],[443,155],[66,188]].map(([x,y])=><circle key={x} cx={x} cy={y} r="4" fill="#64efd6"/>)}
    <g transform="translate(78 24)">
      <rect x="3" y="9" width="274" height="174" rx="15" fill="#041a2f" opacity=".3"/>
      <rect width="274" height="174" rx="15" fill="url(#sheet)"/>
      <path d="M0 31H274" stroke="#c3dbe6"/>
      {[0,1,2].map(i=><circle key={i} cx={17+10*i} cy="16" r="3" fill={i?'#aacbd8':'#0cb999'}/>)}
      <rect x="187" y="13" width="68" height="6" rx="3" fill="#bad8e2"/>
      <path d="M22 49h74M22 59h44" stroke="#264760" strokeWidth="5" strokeLinecap="round"/>
      {[0,1,2].map(i=><path key={i} d={'M19 '+(83+i*27)+'H253'} stroke="#c6dce6" strokeDasharray="4 3"/>)}
      <path d="M20 144l32-20 23 7 39-30 31 9 41-36 26 16 40-35V155H20Z" fill="url(#area)"/>
      <path d="M20 144l32-20 23 7 39-30 31 9 41-36 26 16 40-35" stroke="#00a58c" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>
      <g stroke="#00a58c" fill="#fff" strokeWidth="3">{[[52,124],[114,101],[186,74],[252,55]].map(([x,y])=><circle key={x} cx={x} cy={y} r="4"/>)}</g>
    </g>
    <g transform="translate(274 109)">
      <rect x="2" y="5" width="163" height="102" rx="12" fill="#00182e" opacity=".18"/>
      <rect width="163" height="102" rx="12" fill="#fff"/>
      {[0,1,2].map(i=><g key={i} transform={'translate(15 '+(14+i*27)+')'}>
        <rect width="17" height="17" rx="5" fill="#cff6eb"/>
        <path d="m5 8 3 3 5-6" stroke="#008774" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
        <rect x="26" y="5" width={57-i*8} height="6" rx="3" fill="#b6cfdc"/>
        <rect x="99" y="5" width="32" height="6" rx="3" fill="#6fb9ae"/>
      </g>)}
    </g>
    <g transform="translate(32 103)"><rect width="78" height="78" rx="22" fill="url(#mint)" stroke="#94f9e6" strokeWidth="2"/>
      <path d="m21 40 12 12 25-28" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round"/></g>
  </svg>
}
