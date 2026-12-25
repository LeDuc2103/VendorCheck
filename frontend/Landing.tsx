import {useEffect,useRef,useState} from 'react'
import {ArrowRight,ArrowUpRight,ChevronDown,Check,CheckCircle2,ClipboardCheck,Clock3,
  FileSpreadsheet,Factory,Menu,Play,SearchCheck,ShieldCheck,Wallet,X} from 'lucide-react'
import {Brand,Copyright} from './Shell.tsx'
import {supportEmail} from './AdminContact.tsx'
import {Privacy,Terms,TrialForm} from './TrialForm.tsx'
import {channel,publicLink,type Interest,type Source} from './trials.ts'
import {GuideLinks,GuidePage,type Guide} from './Guides.tsx'
export {guides} from './Guides.tsx'

const rows=[
  ['CT01','260.000','270.000','+10.000','Phụ cấp đêm','Kiểm tra phụ cấp đêm. Bảng kê cao hơn hợp đồng 10.000 đ.'],
  ['CT02','390.000','385.000','−5.000','Kê thấp','Đơn giá khớp nhưng số tiền đề nghị thấp hơn 5.000 đ.'],
  ['CT03','240.000','240.000','0','Sai đơn giá','Bảng kê ghi 31.000 đ/giờ. Đơn giá hợp đồng là 30.000 đ/giờ.'],
  ['CT04','120.000','120.000','0','Thiếu đơn giá','Tổng tiền khớp. Cần bổ sung đơn giá giờ thường trong bảng kê.']
]
const steps=[
  [FileSpreadsheet,'Đối chiếu hai bảng','Ghép bảng công và bảng kê theo mã nhân viên. Tìm mã thiếu, trùng hoặc có giờ công chênh lệch.'],
  [ClipboardCheck,'Chốt số tiền cần trả','Kiểm tra đơn giá, giải trình chênh lệch và chuyển người khác duyệt. Mỗi kỳ đã duyệt được khóa lại.'],
  [Wallet,'Theo dõi công nợ','Ghi nhận từng đợt đã thanh toán, theo dõi số dư và bật email nhắc hạn cho từng người.']
] as const
const plans=[
  ['Trial','Miễn phí 14 ngày','2 tài khoản','3 nhà thầu','Đăng ký dùng thử'],
  ['Basic','Liên hệ báo giá','5 tài khoản','10 nhà thầu','Nhận báo giá Basic'],
  ['Pro','Liên hệ báo giá','Không giới hạn tài khoản','Không giới hạn nhà thầu','Nhận báo giá Pro']
] as const
const faq=[
  ['Tôi có cần cung cấp bảng công thật để xem demo?','Không. Video và bảng tương tác dùng số liệu giả lập. Khi đã có tài khoản, anh chị có thể chọn “Thử dữ liệu mẫu” trong mục Nhập dữ liệu.'],
  ['VendorCheck đọc được tệp Excel nào?','Mỗi tệp .xlsx tối đa 5 MB. Trang tính đầu tiên có tiêu đề ở dòng 1, tối đa 10.000 dòng dữ liệu và 80 cột. Cần tổng hợp mỗi nhân viên thành một dòng cho mỗi kỳ.'],
  ['Dữ liệu nào được gửi lên máy chủ?','Tệp Excel gốc được đọc trên thiết bị. Khi lưu phiên, hệ thống gửi các dòng đã chuẩn hóa, mã nhân viên, giờ và số tiền liên quan lên máy chủ. Xem chi tiết tại mục Quyền riêng tư.'],
  ['Hai người có thể thử trọn quy trình không?','Có. Sau khi cấp Trial, quản trị viên hỗ trợ thêm tài khoản thứ hai. Nhân viên đối soát lập và xác nhận phiên. Chủ doanh nghiệp kiểm tra, duyệt và ghi nhận thanh toán.'],
  ['Hết 14 ngày tôi có bị trừ tiền không?','Không tự động thu phí. Chủ doanh nghiệp có thể đăng nhập, xác minh OTP và chọn gói đang mở bán. Mã QR chỉ dùng để mua dịch vụ VendorCheck. Khoản trả cho nhà thầu được thực hiện riêng.']
]
type Dialog=Interest|'video'|'bao-mat'|'dieu-khoan'
const linkPanel=():Dialog|null=>location.hash==='#bao-mat'?'bao-mat':location.hash==='#dieu-khoan'?'dieu-khoan':null
function Example(){
  const [index,select]=useState(2)
  return <div className="vc-example">
    <div className="vc-preview-bar"><FileSpreadsheet/><strong>Đối soát tháng 11</strong><span>Dữ liệu mẫu</span></div>
    <div className="vc-preview-body">
      <div className="vc-net"><div>Chênh lệch ròng<strong>+5.000 đ</strong></div>
        <div className="vc-compare"><div>Hợp đồng <strong>1.010.000 đ</strong></div>
          <div>Bảng kê <strong>1.015.000 đ</strong></div></div></div>
      <div className="vc-grid-row vc-cols" aria-hidden="true"><span>Mã NV</span><span>Hợp đồng</span><span>Bảng kê</span><span>Chênh (đ)</span></div>
      {rows.map(([id,expected,offered,delta,label],i)=><button key={id} type="button"
        aria-label={id+' · Hợp đồng '+expected+' đ · Bảng kê '+offered+' đ · '+label}
        aria-pressed={i===index} className="vc-grid-row" onClick={()=>select(i)}>
        <strong>{id}</strong><span>{expected}</span><span>{offered}</span><span>{delta}</span></button>)}
      <div aria-live="polite" className="vc-insight"><SearchCheck/><div>
        <strong>{rows[index][0]} · {rows[index][4]}</strong><p>{rows[index][5]}</p></div></div>
      <p className="vc-hint">Chọn từng mã nhân viên để xem chi tiết</p>
    </div>
  </div>
}

export function Landing({guide,logo}:{guide?:Guide,logo?:string}){
  const [source,setSource]=useState<Source>('direct')
  const [panel,setPanel]=useState<Dialog|null>(null)
  const [nav,setNav]=useState(false)
  const [busy,setBusy]=useState(false)
  const dialog=useRef<HTMLDialogElement>(null)
  const menu=useRef<HTMLButtonElement>(null)
  useEffect(()=>{
    setSource(channel(location.search,document.referrer))
    const follow=()=>{
      setNav(false)
      setPanel(linkPanel())
      const id=location.hash.slice(1)
      if(['quy-trinh','goi-dich-vu','giai-dap'].includes(id))document.getElementById(id)?.scrollIntoView()
    }
    follow()
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&menu.current?.getAttribute('aria-expanded')==='true'){setNav(false);menu.current.focus()}}
    window.addEventListener('hashchange',follow)
    window.addEventListener('keydown',key)
    return ()=>{window.removeEventListener('hashchange',follow);window.removeEventListener('keydown',key)}
  },[])
  useEffect(()=>{
    if(!panel)return
    const el=dialog.current!
    const overflow=document.body.style.overflow
    document.body.style.overflow='hidden'
    el.showModal()
    return ()=>{el.close();document.body.style.overflow=overflow}
  },[panel])
  function close(){
    if(busy)return
    if(linkPanel())window.history.replaceState(null,'',location.pathname+location.search)
    setPanel(null)
  }
  const trial=<button className="vc-action" onClick={()=>setPanel('Trial')}>Dùng thử 14 ngày<ArrowRight/></button>
  const home=guide?publicLink('/',source):''
  return <div className="vc-landing" id="trang-chu">
    <header className="vc-mast"><div className="vc-wrap">
      <a href={home+'#trang-chu'} onClick={()=>setNav(false)} aria-label="VendorCheck trang chủ"><Brand logo={logo}/></a>
      <nav id="vc-navigation" className={nav?'is-open':''} onClick={()=>setNav(false)} aria-label="Giới thiệu sản phẩm">
        <a href={home+'#quy-trinh'}>Cách hoạt động</a><a href={home+'#goi-dich-vu'}>Gói dịch vụ</a><a href={home+'#giai-dap'}>Giải đáp</a>
      </nav>
      <div className="vc-head-actions"><a className="vc-login" href={home+'#dang-nhap'}>Đăng nhập<ArrowUpRight/></a>
        <button className="vc-action" onClick={()=>setPanel('Demo')}>Đặt lịch demo</button>
        <button className="vc-menu" ref={menu} aria-label="Menu" aria-expanded={nav} aria-controls="vc-navigation" onClick={()=>setNav(!nav)}>{nav?<X/>:<Menu/>}</button></div>
    </div></header>
    <main onClick={()=>setNav(false)}>
      {guide?<GuidePage guide={guide} source={source} demo={()=>setPanel('Demo')}/>:<>
      <section className="vc-hero"><div className="vc-wrap">
        <div className="vc-copy">
          <div className="vc-eyebrow"><Factory/> Dành cho nhà máy & xưởng sản xuất</div>
          <h1>Đối soát chi phí<br/><em>lao động thuê ngoài</em></h1>
          <p>So khớp bảng công nhà máy với bảng kê nhà thầu và đơn giá hợp đồng. Tìm đúng dòng chênh lệch trước khi duyệt thanh toán.</p>
          <div className="vc-ctas">{trial}<button className="vc-play" onClick={()=>setPanel('video')}><Play/>Xem video demo</button></div>
          <div className="vc-assure"><ShieldCheck/>Miễn phí 14 ngày kể từ khi được cấp tài khoản.</div>
        </div>
        <div className="vc-showcase"><Example/></div>
      </div></section>
      <section id="quy-trinh" className="vc-band"><div className="vc-wrap">
        <div className="vc-eyebrow">Quy trình đối soát</div>
        <h2>Từ bảng công đến khi tất toán</h2>
        <div className="vc-steps">{steps.map(([Icon,title,description],i)=>
          <div key={title}><div className="vc-step-icon"><Icon/></div>
            <h3>{i+1}. {title}</h3><p>{description}</p></div>)}</div>
      </div></section>
      <section className="vc-band" id="goi-dich-vu"><div className="vc-wrap">
        <div className="vc-eyebrow">Gói dịch vụ</div>
        <h2>Chọn theo quy mô nhà máy</h2>
        <div className="vc-plans">{plans.map(([name,price,accounts,vendors,cta])=>
          <div key={name}><h3>{name}</h3><strong>{price}</strong>
            <ul>{[accounts,vendors,'Đối soát, phê duyệt và công nợ'].map(detail=><li key={detail}><Check/>{detail}</li>)}</ul>
            <button className="vc-action" onClick={()=>setPanel(name)}>{cta}<ArrowRight/></button></div>)}</div>
        <p className="vc-plan-note">Giới hạn áp dụng cho tài khoản và nhà thầu đang hoạt động. Các gói trả phí có kỳ 1, 3, 6 hoặc 12 tháng tùy thời điểm mở bán.</p>
      </div></section>
      <GuideLinks source={source}/>
      <section className="vc-band" id="giai-dap"><div className="vc-wrap">
        <div><div className="vc-eyebrow">Giải đáp</div><h2>Câu hỏi thường gặp</h2>
          <button className="vc-play" onClick={()=>setPanel('Demo')}><Clock3/>Đặt lịch demo</button></div>
        <div>{faq.map(([question,answer])=><details key={question}><summary>{question}<ChevronDown/></summary><p>{answer}</p></details>)}</div>
      </div></section>
      </>}
      <section className="vc-end"><div className="vc-wrap"><div><CheckCircle2/><h2>Thử đối soát một kỳ cùng đội ngũ của bạn</h2></div>{trial}</div></section>
    </main>
    <div className="vc-wrap vc-bottom"><Brand logo={logo}/><div>
      <a href="#bao-mat">Quyền riêng tư</a><a href="#dieu-khoan">Điều khoản sử dụng</a>
      <a href={'mailto:'+supportEmail}>{supportEmail}</a>
    </div><Copyright/></div>
    {panel&&<dialog ref={dialog} aria-labelledby="vc-dialog-title" className={'vc-popup '+(panel==='video'?'vc-movie':'')}
        onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===dialog.current)close()}}>
      <div className="vc-inner">
        <button className="vc-close" aria-label="Đóng" disabled={busy} onClick={close}><X/></button>
        {panel==='video'?<>
          <h2 id="vc-dialog-title">Một kỳ đối soát mẫu</h2>
          <video controls autoPlay muted playsInline preload="none" src="/vendorcheck-demo.mp4" aria-label="Minh họa đối chiếu 4 mã nhân viên, có chữ hướng dẫn trên hình"/>
          <p>Ví dụ giả lập · <a href="/vendorcheck-demo.mp4" download>Tải video</a></p>
          <details><summary>Xem nội dung bằng chữ</summary><p>{rows.map(row=>row[0]+' · '+row[5]).join(' ')} Sau khi kiểm tra, người lập xác nhận và chuyển người khác duyệt. Kế toán theo dõi hạn và số tiền còn phải trả.</p></details>
        </>:panel==='bao-mat'||panel==='dieu-khoan'?<>
          <h2 id="vc-dialog-title">{panel==='bao-mat'?'Quyền riêng tư':'Điều khoản sử dụng'}</h2>
          {panel==='bao-mat'?<Privacy/>:<Terms/>}
        </>:<TrialForm interest={panel} onBusy={setBusy} done={close}/>}
      </div>
    </dialog>}
  </div>
}
