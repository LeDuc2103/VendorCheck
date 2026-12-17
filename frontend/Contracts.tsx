import {useMemo,useState,type FormEvent} from 'react'
import {FileSignature,Plus,Save,TriangleAlert} from 'lucide-react'
import {request,type Catalog,type Contract,type Review} from './api.ts'
import {rateKeys,type Result} from './check.ts'
import {cash,hoursForRate,monthLabel,rateLabel,rateNames,reviewedRows} from './pricing.ts'
import './contracts.css'

type Props={catalog:Catalog,adminPath?:string,task:(action:()=>Promise<void>)=>void,
  refresh:()=>Promise<void>,disabled:boolean,initialVendor?:string}

export function Contracts({catalog,adminPath,task,refresh,disabled,initialVendor}:Props){
  const [selected,setSelected]=useState(initialVendor||catalog.vendors[0]?.vendorId||'')
  const [edit,setEdit]=useState<Contract>()
  const [notice,setNotice]=useState('')
  const [formKey,setFormKey]=useState(0)
  const vendor=catalog.vendors.find(v=>v.vendorId===selected)
  const contracts=(catalog.contracts??[]).filter(c=>c.vendorId===selected)
  const path=(adminPath?adminPath+'/':'')+'contracts/'+selected
  const currentMonth=new Date(Date.now()+7*3600000).toISOString().slice(0,7)
  function status(c:Contract){
    if(c.isArchived)return 'Đã ngừng'
    if(currentMonth<c.startMonth.slice(0,7))return 'Sắp hiệu lực'
    return currentMonth>c.endMonth.slice(0,7)?'Đã hết hạn':'Đang hiệu lực'
  }
  function change(body:object,message:string){
    setNotice('')
    task(async()=>{
      await request(path,body)
      setEdit(undefined);setFormKey(n=>n+1);setNotice(message)
      await refresh()
    })
  }
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const form=new FormData(e.currentTarget)
    const code=String(form.get('code')).trim()
    const startMonth=form.get('startMonth')+'-01',endMonth=form.get('endMonth')+'-01'
    if(!code||startMonth>endMonth){setNotice('Kiểm tra số hợp đồng và tháng kết thúc.');return}
    const prices=Object.fromEntries(rateKeys.map(k=>[k,Number(form.get(k))]))
    if(rateKeys.some(k=>prices[k]<=0)){setNotice('Mỗi đơn giá phải lớn hơn 0 đồng.');return}
    if(edit&&!window.confirm('Thay toàn bộ kỳ giá của '+edit.code+'? Các phiên đã lưu vẫn dùng giá cũ.'))return
    change({terms:{code,startMonth,endMonth,...prices},replaces:edit?.contractId},
      edit?'Đã thay bộ giá. Các phiên đã lưu giữ nguyên.':'Đã thêm bộ giá cho '+code+'.')
  }
  if(!catalog.vendors.length)return <article className="empty">Cần có nhà thầu trước khi thêm hợp đồng.</article>
  return <section className="contracts">
    <div className="line">
      <label>Nhà thầu<select value={selected} disabled={disabled} onChange={e=>{
        setSelected(e.target.value);setEdit(undefined);setNotice('')
      }}>{catalog.vendors.map(v=><option key={v.vendorId} value={v.vendorId}>{v.code} · {v.name}{v.isArchived?' · Đã ngừng':''}</option>)}</select></label>
      <p>Mỗi tháng áp dụng một bộ giá. Các phiên đã lưu giữ nguyên đơn giá của phiên đó.</p>
    </div>
    {notice&&<p className="rate-note" role="status">{notice}</p>}
    {vendor&&!vendor.isArchived&&<article>
      <h2><FileSignature/>{edit?'Thay bộ giá · '+edit.code:'Thêm hợp đồng hoặc phụ lục'}</h2>
      <form key={selected+(edit?.contractId??'')+formKey} onSubmit={submit}>
        <label>Số hợp đồng / phụ lục<input name="code" defaultValue={edit?.code} placeholder="VD · HĐ-01/2026" maxLength={80} required/></label>
        <label>Từ tháng<input name="startMonth" type="month" defaultValue={edit?.startMonth.slice(0,7)} required/></label>
        <label>Đến hết tháng<input name="endMonth" type="month" defaultValue={edit?.endMonth.slice(0,7)} required/></label>
        <div className="rate-grid">{rateKeys.map((k,i)=><label key={k}>{rateNames[i]} (đ/giờ)
          <input name={k} inputMode="numeric" pattern="[0-9]{1,12}" maxLength={12} required defaultValue={edit?.[k]}
            placeholder={['30000','45000','90000','10000'][i]}/></label>)}</div>
        <p>Giờ thường, tăng ca và ngày lễ tính riêng. Phụ cấp đêm cộng thêm cho giờ đã tính trong ba nhóm trên. Nhập số đồng nguyên dương.</p>
        <div className="buttons">{edit&&<button type="button" onClick={()=>setEdit(undefined)}>Hủy</button>}
          <button className="primary" disabled={disabled}>{edit?<Save/>:<Plus/>}{edit?'Lưu bộ giá mới':'Thêm bộ giá'}</button></div>
      </form>
    </article>}
    <article><h2>Các kỳ giá của nhà thầu</h2>
      {!contracts.length?<p className="empty">Chưa có bộ giá. Khi đối soát, hệ thống chỉ so sánh hai file.</p>:
        contracts.map(c=><section className="rate-record" key={c.contractId}>
          <div><div className="rate-title"><strong>{c.code}</strong><em className={status(c)==='Đang hiệu lực'?'ok':'rate-tag'}>{status(c)}</em></div>
            <p>{monthLabel(c.startMonth)} – {monthLabel(c.endMonth)} · {rateLabel(c)}</p></div>
          {!c.isArchived&&vendor&&!vendor.isArchived&&<div className="buttons">
            <button disabled={disabled} onClick={()=>{setNotice('');setEdit(c)}}>Thay bộ giá</button>
            <button disabled={disabled} onClick={()=>{
              if(window.confirm('Ngừng áp dụng '+c.code+' cho các lần lưu tới? Lịch sử được giữ nguyên.'))
                change({archive:true,replaces:c.contractId},'Đã ngừng áp dụng bộ giá.')
            }}>Ngừng</button></div>}
        </section>)}
    </article>
  </section>
}

export function PriceNotice({contract}:{contract?:Contract}){
  return contract?<div className="rate-note" role="status">
    <strong>Áp dụng {contract.code} · {monthLabel(contract.startMonth)} – {monthLabel(contract.endMonth)}</strong>
    <p>Đơn giá mỗi giờ · {rateLabel(contract)}</p>
    <p>Giờ đêm đã nằm trong giờ làm, chỉ cộng phụ cấp. Bỏ cột giờ lễ hoặc đêm nếu không phát sinh.</p>
  </div>:<p role="status" className="rate-note missing-price"><TriangleAlert/>Chưa có giá hợp đồng cho tháng này. Chỉ đối chiếu hai file.</p>
}

export function PriceReview({review,rows}:{review:Review|null,rows:Result[]}){
  const [filter,setFilter]=useState('all')
  const [page,setPage]=useState(0)
  const [query,setQuery]=useState('')
  const details=useMemo(()=>review?reviewedRows(rows,review):[],[rows,review])
  if(!review)return <p className="rate-note missing-price" role="status"><TriangleAlert/>Phiên này chỉ đối chiếu hai file, không có giá hợp đồng được áp dụng.</p>
  const {contract,expected,requested,higher,lower}=review
  const selected=details.filter(r=>r.line.id.toLowerCase().includes(query.trim().toLowerCase())&&
    (filter==='all'||(filter==='price'?r.line.wrongRates.length:filter==='money'?r.line.delta!=null&&BigInt(r.line.delta)!==0n:r.flags.length)))
  const flagged=details.filter(r=>r.flags.length).length
  const pages=Math.ceil(selected.length/50)
  return <article className="rate-review">
    <div className="line"><h2><FileSignature/>Theo hợp đồng · {contract.code}</h2>
      <em className={flagged||!details.length?'warn':'ok'}>{details.length?flagged+' mã cần kiểm tra':'Chưa đủ dữ liệu'}</em></div>
    <p>{monthLabel(contract.startMonth)} – {monthLabel(contract.endMonth)} · {rateLabel(contract)}</p>
    <div className="rate-grid">{['Theo giờ nhà máy','Nhà thầu đề nghị','Đề nghị cao hơn','Đề nghị thấp hơn'].map((name,i)=>
      <div key={name}><span>{name}</span><strong>{cash([expected,requested,higher,lower][i])}</strong></div>)}</div>
    <p>Tính trên {details.length}/{rows.length} mã ghép 1–1. Dấu — nghĩa là thiếu dữ liệu. Loại mã trùng hoặc thiếu một bên. Tiền hợp đồng tính từ giờ nhà máy và phụ cấp đêm, làm tròn từng mã đến đồng.</p>
    {details.length>0&&<>
      <div className="review-filters">
        <select aria-label="Lọc cảnh báo hợp đồng" value={filter} onChange={e=>{setFilter(e.target.value);setPage(0)}}>
          <option value="all">Tất cả mã đã tính</option><option value="flags">Cần kiểm tra</option>
          <option value="price">Sai đơn giá</option><option value="money">Lệch đề nghị thanh toán</option>
        </select>
        <input aria-label="Tìm mã theo hợp đồng" value={query} placeholder="Tìm mã nhân viên" onChange={e=>{setQuery(e.target.value);setPage(0)}}/>
      </div>
      {!selected.length?<p className="empty">Không có mã phù hợp.</p>:<div className="scroll">
        <table><thead><tr><th>Mã</th><th>Kiểm tra hợp đồng</th><th>Theo hợp đồng</th><th>Đề nghị</th><th>Đề nghị trừ hợp đồng</th></tr></thead>
        <tbody>{selected.slice(page*50,page*50+50).map(({line,factory,supplier,flags})=><tr key={line.id}>
          <td><strong>{line.id}</strong></td>
          <td><details><summary className={flags.length?'rate-warn':''}>{flags.join(' · ')||'Khớp hợp đồng'}</summary>
            {rateKeys.map((k,i)=><div key={k}>{rateNames[i]} · {hoursForRate(factory)[i].toLocaleString('vi-VN')} giờ công / {hoursForRate(supplier)[i].toLocaleString('vi-VN')} giờ kê
              {' · Giá kê '+cash(supplier[k])+' / Giá HĐ '+cash(contract[k])}</div>)}
          </details></td>
          <td data-label="Theo hợp đồng">{cash(line.expected)}</td><td data-label="Đề nghị">{cash(supplier.amount)}</td>
          <td data-label="Chênh lệch"><strong>{line.delta&&BigInt(line.delta)>0n?'+':''}{cash(line.delta)}</strong></td>
        </tr>)}</tbody></table></div>}
      {pages>1&&<div className="buttons"><button disabled={!page} onClick={()=>setPage(page-1)}>Trước</button>
        Trang {page+1}/{pages}<button disabled={page+1>=pages} onClick={()=>setPage(page+1)}>Sau</button></div>}
    </>}
  </article>
}
