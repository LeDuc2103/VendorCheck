import {useEffect,useRef,useState} from 'react'
import {ArrowRight,CheckCircle2,Clock3,Copy,LogOut,Package,RefreshCw,ScanLine} from 'lucide-react'
import {QRCodeSVG} from 'qrcode.react'
import {usePaymentUpdates} from './usePaymentUpdates.ts'
import {AdminContact} from './AdminContact.tsx'
import {Brand,Copyright} from './Shell.tsx'
import {request} from './api.ts'
import type {Account} from './Auth.tsx'
import {money,when,time,terms,orderNames,vietQR,type Price,type Order,type Checkout,type Catalogue} from './subscription.ts'
import './subscription.css'

export function Renewal({account,logout}:{account:Account,logout:()=>void}){
  return <div className="renewal">
    <header><Brand/><button type="button" onClick={logout}><LogOut/>Đăng xuất</button></header>
    <main><Subscription account={account}/></main><Copyright/>
  </div>
}

// On phones the button can be far below the QR or result that replaces it.
// A stable ref runs only when that element appears, even while the timer updates.
function revealPayment(element:HTMLElement|null){
  element?.scrollIntoView({block:'nearest'})
}

function Payment({checkout,order,expires,disabled,onCancel,onReload}:{
  checkout:Checkout,order:Order,expires:number,disabled:boolean,onCancel:()=>void,onReload:()=>void
}){
  const [now,setNow]=useState(Date.now)
  const [notice,setNotice]=useState('')
  const seconds=Math.max(0,Math.ceil((expires-now)/1000))
  useEffect(()=>{
    const clock=window.setInterval(()=>setNow(Date.now()),1000)
    return ()=>window.clearInterval(clock)
  },[])
  async function copy(value:string){
    try{await navigator.clipboard.writeText(value);setNotice('Đã sao chép '+value)}
    catch{setNotice('Hãy chọn và sao chép trực tiếp thông tin phía trên.')}
  }
  return <article className="qr-checkout">
    <div className="qr-side" ref={revealPayment}>
      <h2><ScanLine/>Quét mã thanh toán</h2>
      {seconds?<><QRCodeSVG value={vietQR(checkout.bin,checkout.accountNumber,order.amount,order.code)}
        size={242} marginSize={4} level="M" title={'VietQR đơn '+order.code}/>
        <div className="billing-pill"><Clock3/>Còn {Math.floor(seconds/60)} phút {String(seconds%60).padStart(2,'0')} giây</div></>:
        <p role="alert">Mã đã hết hạn. Không chuyển tiền vào đơn này.</p>}
    </div>
    <div className="qr-info">
      <small>{order.plan} · {order.months} tháng</small><h2>{money(order.amount)}</h2>
      {!!seconds&&<dl>
        <div><dt>Ngân hàng</dt><dd>{checkout.bank}</dd></div>
        <div><dt>Chủ tài khoản</dt><dd>{checkout.holder}</dd></div>
        <div><dt>Số tài khoản</dt><dd>{checkout.accountNumber}<button type="button" className="link" aria-label="Sao chép số tài khoản" onClick={()=>copy(checkout.accountNumber)}><Copy/></button></dd></div>
        <div><dt>Nội dung chuyển khoản</dt><dd>{order.code}<button type="button" className="link" aria-label="Sao chép mã đơn" onClick={()=>copy(order.code)}><Copy/></button></dd></div>
      </dl>}
      {notice&&<p role="status">{notice}</p>}
      {!!seconds&&<p className="billing-pill Pending" role="status"><Clock3/>Đang chờ SePay xác nhận</p>}
      <p>Kiểm tra đúng chủ tài khoản, số tiền và mã đơn trước khi chuyển. Trang sẽ tự cập nhật. Nếu đã chuyển, hãy giữ chứng từ, đừng hủy đơn hoặc chuyển lần nữa.</p>
      <div className="buttons">
        <button type="button" disabled={disabled} onClick={onReload}><RefreshCw/>Kiểm tra giao dịch</button>
        {!!seconds&&<button type="button" disabled={disabled} className="link" onClick={onCancel}>Hủy đơn chưa chuyển</button>}
      </div>
    </div>
  </article>
}

export function Subscription({account}:{account:Account}){
  const [data,setData]=useState<Catalogue>()
  const [term,setTerm]=useState(1)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [expires,setExpires]=useState(0)
  const sequence=useRef(0)
  const pending=data?.orders.find(o=>o.code===data.checkout?.code&&o.status==='Pending')
  const latest=data?.orders[0]
  const review=latest?.status==='Review'
  // The browser may have reloaded while the customer was in the bank app.
  const success=!busy&&!error&&data&&latest?.status==='Paid'&&latest.paidAt&&latest.accessUntil===data.accessUntil&&
    latest.plan===data.plan&&Date.parse(data.now)-Date.parse(latest.paidAt)<30*60_000?latest:undefined
  async function load(write?:()=>Promise<unknown>,silent=false){
    const n=++sequence.current
    if(!silent)setBusy(true)
    try{
      if(write)await write()
      const started=Date.now()
      const next=await request<Catalogue>('subscriptions')
      if(sequence.current!==n)return
      const order=next.orders.find(o=>o.code===next.checkout?.code)
      if(order){
        setExpires(started+Date.parse(order.expiresAt)-Date.parse(next.now))
      }
      setData(next);setError('')
    }catch(e){
      if(sequence.current===n)setError(write?'Tải lại để kiểm tra trước khi thao tác tiếp. '+(e instanceof Error?e.message:''):
        'Chưa cập nhật được trạng thái. Kiểm tra kết nối và tải lại trước khi chuyển tiền.')
    }finally{if(sequence.current===n)setBusy(false)}
  }
  useEffect(()=>{void load();return ()=>{sequence.current++}},[])
  const updates=usePaymentUpdates(busy?undefined:pending,!!data?.reconcile,review&&!busy,data?.now,data?.checkout?.nextCheckAt,
    ()=>load(undefined,true))
  useEffect(()=>{
    if(success&&(account.accessUntil!==success.accessUntil||account.plan!==success.plan))
      window.dispatchEvent(new Event('focus'))
  },[success?.code,account.accessUntil,account.plan])
  const expired=!!data?.accessUntil&&data.accessUntil<data.today
  const activeBasic=data?.plan==='Basic'&&!!data.accessUntil&&!expired
  function buy(price:Price){
    if(!price.until||!price.amount||busy||error)return
    const {plan,months,revision,amount}=price
    const note=activeBasic&&plan==='Pro'?'\nBạn dùng Pro ngay sau khi thanh toán thành công, dự kiến đến hết '+when(price.until)+'.':''
    if(!confirm('Tạo đơn '+plan+' · '+months+' tháng cho '+account.company+' với số tiền '+money(amount)+'?'+note))return
    void load(()=>request('subscriptions/orders',{plan,months,revision,amount,tenantRevision:data?.tenantRevision}))
  }
  function cancel(){
    if(!pending||!confirm('Chỉ hủy nếu chưa chuyển khoản. Sau khi hủy, mã này không thể tự động gia hạn.'))return
    void load(()=>request('subscriptions/orders/'+pending.code+'/cancel',{}))
  }
  return <section className="subscriptions">
    <div className="line"><div><h1>{account.renewalOnly?'Gia hạn dịch vụ':'Gói dịch vụ'}</h1><p>{account.company}</p></div>
      <button onClick={()=>void load()} disabled={busy}><RefreshCw/>Tải lại</button></div>
    {error&&<aside role="alert" ref={revealPayment}>{error}</aside>}
    {!data&&busy&&<p role="status">Đang tải bảng giá…</p>}
    {data&&<>
      <article className="subscription-summary"><div><small>GÓI HIỆN TẠI</small><h2><Package/>{data.plan}</h2></div>
        <div><span>{expired?'Đã hết hạn':'Sử dụng đến hết ngày'}</span><strong>{when(data.accessUntil)}</strong></div>
        <p>{expired?'Chỉ trang gia hạn khả dụng. Dữ liệu nghiệp vụ sẽ mở lại khi thanh toán thành công.':
          data.plan==='Trial'?'Kích hoạt gói mới ngay khi nhận tiền và giữ toàn bộ ngày dùng thử còn lại.':
          activeBasic?'Khi nâng cấp, bạn trả đủ giá Pro và dùng Pro ngay sau khi thanh toán thành công. Kỳ mới được cộng tiếp sau ngày hết hạn Basic.':
          data.plan==='Pro'&&data.accessUntil?'Bạn có thể gia hạn Pro. Để chuyển xuống Basic khi Pro còn hạn, hãy liên hệ quản trị viên.':
          'Liên hệ quản trị viên để thay đổi gói dịch vụ.'}</p>
      </article>
      {success&&<div className="payment-success" role="status" ref={revealPayment}><CheckCircle2/>Thanh toán thành công. Đã nhận {money(success.amount)}. Gói {success.plan} có hiệu lực đến hết {when(success.accessUntil)}.</div>}
      {!data.configured&&<p className="billing-hint">Chưa mở thanh toán QR. <AdminContact/> để mua hoặc gia hạn. Hãy ghi tên doanh nghiệp, gói và số tháng mong muốn.</p>}
      {review&&<aside role="alert" ref={revealPayment}>Đã nhận thông báo giao dịch cho đơn {latest.code}. Vui lòng giữ chứng từ, không chuyển thêm tiền và <AdminContact/> để đối chiếu.</aside>}
      {pending&&updates.notice&&<p className="billing-hint" role="status">{updates.notice}</p>}
      {pending&&data.checkout&&!error?<Payment key={pending.code} checkout={data.checkout} order={pending}
        disabled={busy||updates.checking} expires={expires} onCancel={cancel} onReload={updates.check}/>:<>
        <div className="line"><h2>Chọn thời hạn</h2><div className="billing-terms" role="group" aria-label="Kỳ thanh toán">
          {terms.map(n=><button key={n} aria-pressed={term===n} onClick={()=>setTerm(n)}>{n} tháng</button>)}
        </div></div>
        {data.configured&&!review&&<p>Chọn gói và xác nhận tạo đơn để nhận VietQR. Quét mã trong ứng dụng ngân hàng. Gói tự kích hoạt sau khi nhận đủ tiền.</p>}
        <div className="offers">{data.prices.filter(p=>p.months===term).map(p=><article key={p.plan}>
          <h2>{p.plan}</h2>
          <p>{p.plan==='Basic'?'5 tài khoản · 10 nhà thầu':'Không giới hạn tài khoản và nhà thầu'}</p>
          <div className="offer-price">{money(p.amount)}{p.amount!==null&&<span> / {term} tháng</span>}</div>
          {p.until&&p.amount!==null&&<p>Dự kiến dùng đến hết {when(p.until)}</p>}
          {p.until?<button className="primary" disabled={busy||!!error||review||!data.configured||!p.amount}
            onClick={()=>buy(p)}>{data.plan===p.plan?'Gia hạn':activeBasic&&p.plan==='Pro'?'Nâng cấp lên':'Mua gói'} {p.plan}<ArrowRight/></button>:<div><AdminContact/> để đổi gói</div>}
        </article>)}</div>
      </>}
      <article className="order-history"><h2>Lịch sử đơn hàng</h2>
        {!data.orders.length&&<p>Chưa có đơn mua gói dịch vụ.</p>}
        {data.orders.map(o=><div className="billing-line" key={o.code}><div><strong>{o.plan} · {o.months} tháng</strong>
          <p>{time(o.createdAt)} · {o.code}</p></div><strong>{money(o.amount)}</strong>
          <span className={'billing-pill '+o.status}>{orderNames[o.status]}</span></div>)}
      </article>
      {data.configured&&<p>Đơn QR có hiệu lực 30 phút. Thời gian tính theo giờ Việt Nam. <AdminContact/></p>}
    </>}
  </section>
}
