import {useEffect,useState} from 'react'
import {CheckCircle2,Circle,Clock3,Pencil,RefreshCw,Settings2} from 'lucide-react'
import {request} from './api.ts'
import {money,time,orderNames,type Price,type Order} from './subscription.ts'
import './subscription.css'

type Configuration={enabled:boolean,bankReady:boolean,signed:boolean,ready:boolean,apiReady:boolean}
type Receipt={id:string,apiId:string|null,code:string,tenantId:string,amount:number,transferredAt:string,outcome:string,reviewedAt:string|null,note:string|null}
type Ledger={configuration:Configuration,prices:Price[],orders:{tenantId:string,order:Order}[],receipts:Receipt[]}
type Props={
  companies:{tenantId:string,name:string,plan:string,isBlocked:boolean,accessUntil:string|null}[]
  plans:{name:string,users:number|null,vendors:number|null}[]
  today:string
}
const reasons:Record<string,string>={Applied:'Đã cộng hạn',AmountMismatch:'Sai số tiền',InvalidTime:'Sai thời điểm',
  Changed:'Quyền hoặc gói đã thay đổi',Duplicate:'Đơn đã nhận tiền',Expired:'QR hết hạn',Cancelled:'Đơn đã hủy',Review:'Đơn đang đối chiếu'}

function Setup({config,priced}:{config:Configuration,priced:number}){
  const checks:[boolean,string][]=[[config.bankReady,'Tài khoản nhận'],[config.signed,'Khóa webhook'],
    [priced>0,'Giá bán ('+priced+'/8)'],[config.enabled,'Bật QR']]
  return <details className="billing-guide">
    <summary><Settings2 size={20}/><strong>Hướng dẫn cấu hình SePay</strong>
      <span className={'billing-pill '+(config.ready&&priced?'Paid':'Pending')}>{config.ready&&priced?'Đã bật QR':'Chưa mở QR'}</span></summary>
    <div className="setup-progress">{checks.map(([ok,label])=><span key={label}>
      {ok?<CheckCircle2 size={16} aria-label="Đã có"/>:<Circle size={16} aria-label="Còn thiếu"/>}{label}</span>)}</div>
    <ol>
      <li>Kết nối tài khoản ngân hàng nhận VND với SePay. Dùng tài khoản thường, không dùng tài khoản ảo. Cấu hình mã thanh toán có tiền tố <code>VCK</code> và đúng 16 ký tự chữ hoặc số phía sau.</li>
      <li>Tạo webhook cho tiền vào tài khoản này, phương thức POST, JSON, xác thực HMAC-SHA256. Bật gửi lại khi lỗi. Dùng địa chỉ sau cho bản chính thức.
        <code className="hook-url">https://vendorcheck-theta.vercel.app/api/webhooks/sepay</code></li>
      <li>Trong Vercel → Settings → Environment Variables → Production, đặt <code>VC_SEPAY_BANK</code> trùng trường gateway, <code>VC_SEPAY_BIN</code> là BIN ngân hàng 6 chữ số, <code>VC_SEPAY_ACCOUNT</code> là số tài khoản và <code>VC_SEPAY_HOLDER</code> là tên chủ tài khoản.</li>
      <li>Lưu khóa HMAC của webhook (32–512 ký tự) vào biến bí mật <code>VC_SEPAY_HMAC_SECRET</code> ở máy chủ. Không nhập khóa vào bảng giá hoặc ghi chú.</li>
      <li>Kiểm tra thông tin nhận tiền rồi đặt <code>VC_SEPAY_ENABLED=1</code> và triển khai lại. Gửi sự kiện thử từ SePay, xác minh phản hồi 201 và đối chiếu tài khoản trước khi mở giá bán.</li>
      <li>Để tự đối soát khi thiếu webhook, lưu <code>VC_SEPAY_API_TOKEN</code> riêng trong Vercel Production dưới dạng Sensitive và triển khai lại. <a href="https://developer.sepay.vn/vi/sepay-api/v2/tao-api-token" target="_blank" rel="noopener noreferrer">Hướng dẫn lấy token</a>. Chỉ dùng token thật trên bản chính thức.</li>
    </ol>
    <p><strong>Đối soát dự phòng qua API</strong> · {config.apiReady?'Đã cấu hình, cần kiểm tra quyền kết nối':'Chưa bật. Webhook hoạt động độc lập khi QR được bật'}</p>
    <p>Trạng thái trên chỉ kiểm tra cấu hình máy chủ. <a href="https://developer.sepay.vn/vi/sepay-webhooks/tao-webhook" target="_blank" rel="noopener noreferrer">Xem hướng dẫn của SePay</a></p>
  </details>
}

export function SubscriptionAdmin({companies,plans,today}:Props){
  const [data,setData]=useState<Ledger>()
  const [busy,setBusy]=useState(true)
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const [edit,setEdit]=useState<Price>()
  const [amount,setAmount]=useState('')
  const company=(id:string)=>companies.find(c=>c.tenantId===id)?.name??id.slice(0,8)
  const issues=data?.receipts.filter(r=>!r.reviewedAt&&r.outcome!=='Applied')??[]
  const expiring=companies.filter(c=>!c.isBlocked&&c.accessUntil&&c.accessUntil>=today&&Date.parse(c.accessUntil)-Date.parse(today)<=7*86400000)
  const expired=companies.filter(c=>!c.isBlocked&&c.accessUntil&&c.accessUntil<today)
  async function load(path?:string,body?:object,success=''){
    setBusy(true);setMessage('');setError('')
    try{
      if(path)await request('admin/subscriptions/'+path,body)
      setData(await request<Ledger>('admin/subscriptions'))
      setEdit(undefined);setMessage(success)
    }catch(e){setError((e instanceof Error?e.message:'Không thể cập nhật.')+' Hãy tải lại trước khi tiếp tục.')}
    finally{setBusy(false)}
  }
  useEffect(()=>{void load()},[])
  function savePrice(price:Price,value:number|null){
    const {plan,months,revision}=price
    const label=plan+' · '+months+' tháng'
    const action=value===null?'Ngừng bán '+label:'Đặt giá '+label+' là '+money(value)
    if(!confirm(action+'? Đơn đã tạo vẫn giữ giá cũ đến khi QR hết hạn.'))return
    void load('prices',{plan,months,revision,amount:value},'Đã cập nhật '+label+'.')
  }
  function renderPrice(p:Price){
    const label=p.plan+' '+p.months+' tháng'
    if(edit===p)return <form className="price-editor" key={p.months} onSubmit={e=>{e.preventDefault();savePrice(p,Number(amount))}}>
      <label>{label} · VND trọn kỳ
        <input autoFocus inputMode="numeric" required pattern="[1-9][0-9]{0,11}" maxLength={12}
          title="Nhập số nguyên dương, tối đa 12 chữ số" value={amount} onChange={e=>setAmount(e.target.value)}/>
      </label>
      <div className="buttons">
        <button className="primary" disabled={!!error||!/^[1-9]\d{0,11}$/.test(amount)||Number(amount)===p.amount}>Lưu giá</button>
        <button type="button" onClick={()=>setEdit(undefined)}>Hủy</button>
        {p.amount!==null&&<button type="button" className="danger" disabled={!!error} onClick={()=>savePrice(p,null)}>Ngừng bán</button>}
      </div>
    </form>
    return <div key={p.months} className="price-row">
      <span>{p.months} tháng</span><strong>{p.amount===null?'Chưa đặt':money(p.amount)}</strong>
      <button type="button" className="link" aria-label={'Chỉnh giá '+label} disabled={!!error}
        onClick={()=>{setEdit(p);setAmount(p.amount?.toString()??'')}}><Pencil/>{p.amount===null?'Đặt giá':'Sửa'}</button>
    </div>
  }
  return <fieldset className="subscriptions billing-admin" disabled={busy}>
    <div className="line"><div><h2>Bảng giá trọn kỳ · VND</h2><p>Đặt riêng từng kỳ. QR chỉ mở khi có giá và cấu hình SePay đầy đủ.</p></div>
      <button type="button" onClick={()=>void load()}><RefreshCw/>Tải lại bảng giá</button></div>
    {error&&<aside role="alert">{error}</aside>}
    {message&&<div className="payment-success" role="status">{message}</div>}
    {!data&&busy&&<p role="status">Đang tải bảng giá…</p>}
    {data&&<>
      <Setup config={data.configuration} priced={data.prices.filter(p=>p.amount!==null).length}/>
      <div className="plans">{plans.map(p=><article key={p.name}>
        <div className="line"><h2>{p.name}</h2><span className="billing-pill">{companies.filter(c=>c.plan===p.name).length} doanh nghiệp</span></div>
        <p>{p.users===null?'Không giới hạn tài khoản':p.users+' tài khoản'} · {p.vendors===null?'Không giới hạn nhà thầu':p.vendors+' nhà thầu'}</p>
        {p.name==='Trial'?<div className="trial-note"><strong>Miễn phí</strong>
          <p>Chuyển sang Basic hoặc Pro giữ nguyên số ngày dùng thử còn lại.</p></div>:data.prices.filter(r=>r.plan===p.name).map(renderPrice)}
      </article>)}</div>
      <div className="expiry-row"><Clock3 size={18}/>Tất cả các gói
        <span>{expiring.length} sắp hết hạn trong 7 ngày</span><span>{expired.length} đã hết hạn</span>
      </div>
      <details className="billing-guide" key={issues.length} open={issues.length>0}>
        <summary><strong>Đơn hàng và giao dịch SePay</strong><span className={'billing-pill '+(issues.length?'Review':'')}>{issues.length} cần đối chiếu</span></summary>
        <p>Tối đa 50 giao dịch, ưu tiên khoản cần kiểm tra. Đối chiếu sao kê và xử lý với khách trước khi xác nhận. Ghi chú chỉ lưu kết quả, không tự hoàn tiền hoặc cộng hạn.</p>
        {data.receipts.map(r=><div key={r.id} className="receipt">
          <div className="billing-line"><div><strong>{company(r.tenantId)} · {r.code}</strong><p>{r.apiId?'API · '+r.apiId:'Webhook #'+r.id} · {time(r.transferredAt)}</p></div>
            <strong>{money(r.amount)}</strong><span>{reasons[r.outcome]}{r.reviewedAt?' · Đã đối chiếu':''}</span></div>
          {r.note&&<p>{r.note}</p>}
          {r.outcome!=='Applied'&&!r.reviewedAt&&<form onSubmit={e=>{
            e.preventDefault()
            const note=String(new FormData(e.currentTarget).get('note')).trim()
            if(note.length<5){setMessage('Hãy nhập ít nhất 5 ký tự sau khi bỏ khoảng trắng ở hai đầu.');return}
            if(confirm('Xác nhận đã xử lý giao dịch '+(r.apiId??'#'+r.id)+'? Thao tác này không gia hạn hoặc hoàn tiền. Khi hết khoản cần đối chiếu, đơn đang chờ đối chiếu sẽ chuyển sang “Đã hủy”.'))
              void load('receipts/'+r.id+'/review',{note},'Đã ghi nhận kết quả đối chiếu.')
          }}>
            <label>Kết quả xử lý<input name="note" minLength={5} maxLength={300} required pattern=".*\S.*" placeholder="Ghi cách xử lý, tối thiểu 5 ký tự"/></label>
            <button disabled={!!error}>Đánh dấu đã đối chiếu</button>
          </form>}
        </div>)}
        <h3>Đơn gần đây · tối đa 50 đơn</h3>
        {!data.orders.length&&<p>Chưa có đơn mua gói dịch vụ.</p>}
        {data.orders.map(({order:o,tenantId})=><div className="billing-line" key={o.code}>
          <div><strong>{company(tenantId)} · {o.plan} · {o.months} tháng</strong><p>{time(o.createdAt)} · {o.code}</p></div>
          <strong>{money(o.amount)}</strong><span className={'billing-pill '+o.status}>{orderNames[o.status]}</span>
        </div>)}
      </details>
    </>}
  </fieldset>
}
