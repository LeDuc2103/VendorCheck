import {useState,type FormEvent} from 'react'
import {ArrowRight,CheckCircle2} from 'lucide-react'
import {request} from './api.ts'
import {channel,interests,type Interest} from './trials.ts'
import {supportEmail} from './AdminContact.tsx'

export function Privacy(){
  return <div className="vc-policy">
    <p>VendorCheck do LÊ VĂN TÚC vận hành. Bản thông tin áp dụng từ ngày 24/12/2026.</p>
    <h3>Khi anh chị gửi yêu cầu</h3>
    <p>Chúng tôi lưu tên doanh nghiệp, người liên hệ, email, số điện thoại, nhu cầu, thời điểm đồng ý và tên kênh giới thiệu để tư vấn, sắp xếp demo hoặc xét cấp tài khoản. Nguồn được nhận diện từ đường dẫn hoặc trang giới thiệu. Biểu mẫu không yêu cầu bảng công và không đăng ký nhận quảng cáo.</p>
    <p>Quản trị viên có quyền xem và xử lý yêu cầu. Yêu cầu trùng email đang chờ được gộp bằng cách giữ bản đầu tiên. Yêu cầu hết hiệu lực sau 90 ngày và được dọn trong lần chạy hằng ngày hoặc khi mở danh sách tiếp theo. Bản sao lưu phục hồi có thể còn dữ liệu cũ.</p>
    <h3>Khi sử dụng phần mềm</h3>
    <p>Tệp Excel gốc được đọc trên thiết bị. Khi lưu phiên, các dòng đã chuẩn hóa, mã nhân viên, giờ, số tiền và dữ liệu liên quan được gửi đến máy chủ. Dữ liệu nghiệp vụ, tài khoản đã cấp, lịch sử duyệt và thanh toán được quản lý riêng với yêu cầu tư vấn. Xóa yêu cầu không xóa tài khoản.</p>
    <p>Dịch vụ sử dụng Vercel và Neon để xử lý và lưu trữ, có thể ở ngoài Việt Nam. Đăng nhập dùng cookie phiên và nhà cung cấp gửi OTP. SePay xác nhận giao dịch khi mua gói. Chỉ chia sẻ thông tin khi có quyền. Gửi nhầm dữ liệu hoặc để lộ tài khoản có thể khiến thông tin bị truy cập ngoài ý muốn.</p>
    <h3>Quyền lựa chọn và liên hệ</h3>
    <p>Anh chị có thể không gửi biểu mẫu. Để xem, sửa, yêu cầu xóa dữ liệu hoặc rút lại đồng ý, liên hệ <a href={'mailto:'+supportEmail}>{supportEmail}</a>. Chúng tôi sẽ xác minh người yêu cầu trước khi xử lý. Không gửi mật khẩu, OTP hay bảng công qua thư hỗ trợ.</p>
  </div>
}

export function Terms(){
  return <div className="vc-policy">
    <p>Điều khoản sử dụng VendorCheck từ ngày 24/12/2026. Mục mua và gia hạn cập nhật ngày 30/12/2026. Đơn vị vận hành và hỗ trợ là LÊ VĂN TÚC.</p>
    <h3>Dùng thử và tài khoản</h3>
    <p>Gửi yêu cầu chưa tạo tài khoản. Sau khi xác minh, quản trị viên có thể cấp Trial miễn phí 14 ngày, gồm ngày cấp theo giờ Việt Nam. Không tự động thu phí. Mỗi người dùng tài khoản riêng, giữ bí mật mật khẩu và OTP, báo ngay khi nghi ngờ mất quyền kiểm soát.</p>
    <h3>Trách nhiệm của doanh nghiệp</h3>
    <p>Chỉ xử lý dữ liệu mà doanh nghiệp được phép sử dụng. Ưu tiên dữ liệu giả hoặc đã ẩn danh khi thử. Doanh nghiệp kiểm tra đơn giá, bảng công, kết quả và chứng từ trước khi phê duyệt. VendorCheck chỉ ghi nhận các khoản đã trả nhà thầu bên ngoài hệ thống.</p>
    <h3>Mua và gia hạn</h3>
    <p>Chủ doanh nghiệp kiểm tra gói, số tiền và thời hạn trên đơn trước khi chuyển khoản. Thanh toán qua QR áp dụng cho phí dịch vụ.</p>
    <p>Khi nâng từ Basic lên Pro, doanh nghiệp thanh toán đủ giá Pro của kỳ đã chọn. Pro có hiệu lực ngay khi hệ thống xác nhận thanh toán. Doanh nghiệp giữ toàn bộ thời gian Basic còn lại và được cộng thêm kỳ vừa mua.</p>
    <p>Khi hết hạn, chủ doanh nghiệp có thể đăng nhập bằng OTP để gia hạn nếu doanh nghiệp không bị khóa. Để chuyển xuống Basic khi Pro còn hạn hoặc đối soát giao dịch, liên hệ <a href={'mailto:'+supportEmail}>{supportEmail}</a>.</p>
  </div>
}

export function TrialForm({interest,done,onBusy}:{interest:Interest,done:()=>void,onBusy:(value:boolean)=>void}){
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [sent,setSent]=useState(false)
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    if(busy)return
    const data=new FormData(e.currentTarget)
    const text=(key:string)=>String(data.get(key)??'').trim()
    if(text('company').length<2||text('contact').length<2)return setError('Nhập đầy đủ tên doanh nghiệp và người liên hệ.')
    const phone=text('phone').replace(/[. -]/g,'').replace(/^0/,'+84')
    if(!(phone.startsWith('+84')?/^\+84[35789]\d{8}$/:/^\+[1-9]\d{7,14}$/).test(phone))
      return setError('Kiểm tra số di động Việt Nam 10 chữ số hoặc số quốc tế bắt đầu bằng +.')
    if(!data.has('consent'))return setError('Vui lòng xác nhận đồng ý liên hệ.')
    setError('');setBusy(true);onBusy(true)
    try{
      const result=await request<{received:boolean}>('trial-requests',{
        company:text('company'),contact:text('contact'),email:text('email'),phone,
        consent:true,interest,source:channel(location.search,document.referrer),website:text('website')
      },{signal:AbortSignal.timeout(12000)})
      if(!result.received)throw Error('Chưa nhận được xác nhận. Hãy thử lại.')
      setSent(true)
    }catch(e){setError(e instanceof Error&&!(e instanceof TypeError)&&!(e instanceof DOMException)
      ?e.message:'Chưa nhận được xác nhận. Hãy kiểm tra kết nối rồi thử lại.')}
    finally{setBusy(false);onBusy(false)}
  }
  if(sent)return <div className="vc-thanks" role="status">
    <CheckCircle2 size={44}/><h2 id="vc-dialog-title">Đã nhận yêu cầu</h2>
    <p>Quản trị viên sẽ liên hệ để xác minh và tư vấn. Tài khoản dùng thử chỉ được cấp sau khi duyệt.</p>
    <button className="vc-action" onClick={done}>Đóng</button>
  </div>
  return <>
    <div className="vc-eyebrow">Liên hệ VendorCheck</div>
    <h2 id="vc-dialog-title">{interest==='Trial'?'Đăng ký dùng thử 14 ngày':interests[interest]}</h2>
    <p>{interest==='Trial'?'Miễn phí từ ngày Admin cấp tài khoản. Không tự động thu phí.':
      'Đội ngũ VendorCheck sẽ liên hệ để trao đổi nhu cầu của nhà máy.'}</p>
    <form onSubmit={submit} className="vc-intake">
      <label>Tên doanh nghiệp<input name="company" required minLength={2} maxLength={200} autoComplete="organization"/></label>
      <label>Người liên hệ<input name="contact" required minLength={2} maxLength={100} autoComplete="name"/></label>
      <label>Email công việc<input name="email" required type="email" maxLength={254} autoComplete="email"/></label>
      <label>Số điện thoại<input name="phone" required type="tel" maxLength={32} autoComplete="tel"/></label>
      <input hidden name="website" tabIndex={-1} autoComplete="off" aria-label="Để trống"/>
      <details><summary>Thông tin bảo mật và quyền riêng tư</summary><Privacy/></details>
      <label className="vc-consent"><input type="checkbox" name="consent" required/>
        <span>Tôi đồng ý để VendorCheck lưu yêu cầu trong 90 ngày và liên hệ qua email hoặc điện thoại để tư vấn, xác minh và hỗ trợ cấp tài khoản.</span></label>
      {error&&<p role="alert">{error}</p>}
      <button className="vc-action" disabled={busy}>{busy?'Đang gửi…':'Gửi yêu cầu'}<ArrowRight/></button>
    </form>
  </>
}
