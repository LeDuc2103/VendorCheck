import {useState} from 'react'
import {ArrowRight,ArrowUpRight,Download,FileSpreadsheet,Wallet} from 'lucide-react'
import {publicLink,type Source} from './trials.ts'

export const guides=[
  {path:'/doi-soat-bang-cong-excel.html',file:'/mau-doi-soat-bang-cong.xlsx',category:'Nhân sự · Mua hàng',
    title:'Mẫu Excel đối soát bảng công với bảng kê nhà thầu',
    description:'Tải mẫu Excel miễn phí để kiểm tra giờ công, đơn giá hợp đồng và số tiền nhà thầu đề nghị. Xem bốn trường hợp dễ bỏ sót trước khi duyệt.',
    intro:'Hai khoản kê cao và kê thấp có thể bù trừ cho nhau. Cùng kiểm tra một bảng kê chỉ lệch 5.000 đồng nhưng có tới bốn dòng cần xem lại.'},
  {path:'/theo-doi-cong-no-nha-thau.html',file:'/mau-cong-no-nha-thau.xlsx',category:'Kế toán · Công nợ',
    title:'Mẫu Excel theo dõi công nợ nhà thầu theo từng đợt thanh toán',
    description:'Tải mẫu theo dõi công nợ nhà thầu miễn phí. Tách số đã duyệt, tiền đã trả từng đợt và số còn phải trả. Thử tính số dư với một kỳ mẫu.',
    intro:'Một kỳ đã duyệt có thể được thanh toán nhiều lần. Ghi riêng từng đợt giúp kế toán tìm lại chứng từ và biết chính xác số còn phải trả.'}
] as const
export type Guide=typeof guides[number]
const icons=[FileSpreadsheet,Wallet]

export function GuideLinks({source}:{source:Source}){
  return <section className="vc-guides"><div className="vc-wrap">
    <div className="vc-eyebrow">Tài liệu cho nhà máy</div>
    <h2>Thử trên Excel trước khi đăng ký</h2>
    <div className="vc-guide-links">{guides.map(({path,title,category},i)=>{
      const Icon=icons[i]
      return <a key={path} href={publicLink(path,source)}>
        <Icon/><div><small>{category}</small><h3>{title}</h3><strong>Xem hướng dẫn và tải mẫu <ArrowRight/></strong></div>
      </a>
    })}</div>
  </div></section>
}

function Attendance(){
  return <>
    <h2>1. Ghép theo mã nhân viên và kỳ công</h2>
    <p>Chọn đúng nhà thầu, tháng làm việc và hợp đồng áp dụng. Giữ cột mã ở dạng văn bản để không mất số 0 đầu. Nếu máy chấm công xuất mỗi ca một dòng, cộng giờ theo từng mã và loại giờ trước khi ghép. Một mã xuất hiện hai lần ở bảng tổng hợp cần được kiểm tra trước khi tính tiền.</p>
    <p>Trong tệp mẫu, hai trang <strong>Bảng công</strong> và <strong>Bảng kê</strong> đã có bốn mã giả lập. Trang <strong>Đối soát</strong> ghép theo mã. Hãy thử đổi thứ tự hai dòng trong bảng kê để kiểm tra kết quả.</p>
    <h2>2. Tính lại tiền theo hợp đồng</h2>
    <p>Trong ví dụ này, một giờ thường là 30.000 đ, một giờ tăng ca là 45.000 đ và một giờ ngày lễ là 90.000 đ. Giờ đêm được cộng phụ cấp 10.000 đ mỗi giờ. Khi dùng số liệu khác, thay các mức này bằng đơn giá đã thỏa thuận.</p>
    <div className="vc-math"><strong>CT01 · 8 giờ thường, trong đó có 2 giờ đêm</strong>
      <p>8 × 30.000 + 2 × 10.000 = <strong>260.000 đ</strong></p>
      <p>Bảng kê dùng phụ cấp 15.000 đ mỗi giờ nên đề nghị 270.000 đ. Chênh lệch nằm ở 2 giờ đêm.</p></div>
    <h2 id="so-tien">3. Xem riêng từng khoản chênh</h2>
    <table><caption>Chênh lệch = tiền đề nghị − tiền theo hợp đồng</caption>
      <thead><tr><th>Mã</th><th>Chênh lệch</th><th>Việc cần kiểm tra</th></tr></thead>
      <tbody><tr><th scope="row">CT01</th><td>+10.000 đ</td><td>Phụ cấp đêm cao hơn hợp đồng.</td></tr>
        <tr><th scope="row">CT02</th><td>−5.000 đ</td><td>Đơn giá khớp, số tiền đề nghị thấp hơn căn cứ tính.</td></tr>
        <tr><th scope="row">CT03</th><td>0 đ</td><td>Tiền khớp nhưng đơn giá thường ghi 31.000 đ thay vì 30.000 đ.</td></tr>
        <tr><th scope="row">CT04</th><td>0 đ</td><td>Thiếu đơn giá giờ thường trong bảng kê.</td></tr></tbody>
    </table>
    <p>Tổng bảng kê là 1.015.000 đ, cao hơn hợp đồng 5.000 đ. Nếu chỉ nhìn tổng, người duyệt sẽ bỏ qua khoản kê thấp và hai dòng khớp tiền nhưng thiếu hoặc sai căn cứ.</p>
    <h2>4. Chốt số tiền đã thống nhất</h2>
    <p>Gửi lại từng mã cần làm rõ cho nhà thầu. Lưu bảng kê đã sửa, lý do điều chỉnh và người xác nhận. Khi hai bên đã thống nhất, chuyển người khác duyệt và giao số đã duyệt cho kế toán theo dõi.</p>
  </>
}

function Payables(){
  const [second,setSecond]=useState('250000')
  const amount=Number(second)
  const valid=/^\d{1,9}$/.test(second)&&amount<=610000
  return <>
    <h2>1. Ghi số đã duyệt cho từng kỳ</h2>
    <p>Ví dụ nhà thầu đề nghị 1.015.000 đ. Sau khi soát bảng công, hai bên thống nhất và duyệt 1.010.000 đ. Kế toán dùng số đã duyệt để theo dõi công nợ. Giữ nguyên bảng kê ban đầu để tra cứu khi cần.</p>
    <p>Trong tệp mẫu, tạo một mã kỳ riêng cho từng nhà thầu và tháng. Trên trang <strong>Công nợ</strong>, ghi số đã duyệt và hạn trả đã thống nhất. Nếu chưa có hạn, đánh dấu để bổ sung trước khi lập danh sách đến hạn.</p>
    <h2 id="so-tien">2. Ghi mỗi lần trả tiền một dòng</h2>
    <p>Trên trang <strong>Thanh toán</strong>, chọn đúng mã kỳ, ghi ngày chi, số tiền và mã chứng từ. Đợt một đã trả 400.000 đ. Thử thay số tiền đợt hai bên dưới để xem số dư thay đổi.</p>
    <div className="vc-math vc-calc">
      <strong>Kỳ mẫu · 1.010.000 đ đã duyệt</strong><p>Đã trả đợt một 400.000 đ, còn 610.000 đ.</p>
      <label htmlFor="vc-installment">Đợt hai (đồng)</label>
      <input type="text" inputMode="numeric" autoComplete="off" value={second} maxLength={9} id="vc-installment"
        aria-invalid={!valid} aria-describedby="vc-result" onChange={e=>setSecond(e.target.value)}/>
      <output id="vc-result" htmlFor="vc-installment" aria-live="polite">{valid?
        'Còn phải trả '+(610000-amount).toLocaleString('vi-VN')+' đ':'Nhập số nguyên từ 0 đến 610000, không dùng dấu phân cách.'}</output>
      <p>Phép tính mẫu chạy ngay trên thiết bị. Số vừa nhập không được gửi đi.</p>
    </div>
    <h2>3. Kiểm tra số dư và ngày đến hạn</h2>
    <p>Với đợt hai 250.000 đ, tổng đã trả là 650.000 đ. Số còn phải trả là 1.010.000 − 650.000 = 360.000 đ. Hãy so với chứng từ trước khi xác nhận hết nợ.</p>
    <ul><li>Thiếu hạn trả, hỏi người phụ trách hợp đồng để bổ sung.</li>
      <li>Còn dư và đến hạn trong 7 ngày, đưa vào kế hoạch chi.</li>
      <li>Đã qua hạn mà còn dư, kiểm tra xem có chứng từ chưa được ghi nhận.</li>
      <li>Số dư âm, dừng chốt và rà các dòng ghi trùng hoặc sai kỳ.</li></ul>
    <p>Trong VendorCheck, kế toán ghi nhận các khoản đã thanh toán bên ngoài hệ thống và có thể bật email nhắc hạn ở mục Công nợ.</p>
  </>
}

export function GuidePage({guide,source,demo}:{guide:Guide,source:Source,demo:()=>void}){
  const attendance=guide.path===guides[0].path
  const other=attendance?guides[1]:guides[0]
  const demoRows=attendance?[
    ['CT01 · Phụ cấp đêm','+10.000 đ'],['CT02 · Tiền đề nghị','−5.000 đ'],['CT03 · Đơn giá sai','0 đ'],['CT04 · Thiếu giá','0 đ']
  ]:[
    ['Số đã duyệt','1.010.000 đ'],['Đã trả đợt 1','400.000 đ'],['Đã trả đợt 2','250.000 đ']
  ]
  return <article className="vc-guide">
    <div className="vc-guide-top"><div className="vc-wrap">
      <div><a href={publicLink('/',source)}>VendorCheck</a> / {guide.category}
        <h1>{guide.title}</h1><p>{guide.intro}</p>
        <a className="vc-action" href={guide.file} download><Download/>Tải mẫu Excel miễn phí</a>
        <p className="vc-file-note">Tệp .xlsx · Dữ liệu giả lập · Không cần tài khoản</p>
      </div>
      <div className="vc-sheet-sample">
        <div className="vc-preview-bar"><FileSpreadsheet/><strong>{attendance?'Đối soát':'Công nợ'}</strong><span>Kỳ mẫu</span></div>
        <dl>{demoRows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          <div><dt>{attendance?'Chênh lệch ròng':'Còn phải trả'}</dt><dd>{attendance?'+5.000 đ':'360.000 đ'}</dd></div></dl>
        <a href="#so-tien">{attendance?'Xem chi tiết từng mã':'Thử tính số dư'}<ArrowRight/></a>
      </div>
    </div></div>
    <div className="vc-wrap vc-guide-content"><div>{attendance?<Attendance/>:<Payables/>}</div>
      <aside>
        <div><div className="vc-eyebrow">VendorCheck</div><h2>Nhà máy đang đối chiếu nhiều bảng kê?</h2>
          <p>Xem cách ghép dữ liệu, duyệt và theo dõi công nợ trong một kỳ mẫu. Anh chị không cần gửi bảng công thật.</p>
          <button className="vc-action" onClick={demo}>Đặt lịch demo<ArrowUpRight/></button>
          <a href="/vendorcheck-demo.mp4">Xem video 24 giây</a>
        </div>
        <a className="vc-other" href={publicLink(other.path,source)}><FileSpreadsheet/>{other.title}</a>
      </aside>
    </div>
  </article>
}
