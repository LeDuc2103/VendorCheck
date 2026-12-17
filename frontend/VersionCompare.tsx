import {Fragment,useState,type FormEvent} from 'react'
import {ArrowLeft,ArrowRight,ArrowRightLeft,Download,Search,ChevronDown} from 'lucide-react'
import {request,type Run} from './api.ts'
import {extraText,statuses,type Entry,type Result} from './check.ts'
import {changeNames,compareVersions,sources,type VersionRows,type VersionDiff,type SideChange,type Change} from './versions.ts'
import './versions.css'

export type Access={
  userId:string,adminPath?:string,disabled:boolean,task:(action:()=>Promise<void>)=>void
}
type Value=number|bigint|null|undefined
const fmt=(value:Value)=>value==null?'—':value.toLocaleString('vi-VN')
const signed=(value:Value)=>(value!=null&&value>0?'+':'')+fmt(value)
const status=(r?:Result)=>r?statuses[r.status]:'Không có mã'
const version=(r:Run)=>'#'+r.version+' · '+new Date(r.createdAt).toLocaleString('vi-VN',{
  timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'
})

export function VersionCompare({runs,start,back,disabled,task,userId,adminPath}:Access&{
  runs:Run[],start:Run,back:()=>void
}){
  const at=runs.findIndex(r=>r.runId===start.runId)
  const [older,setOlder]=useState(Math.max(0,at-1))
  const [newer,setNewer]=useState(Math.max(1,at))
  const [diff,setDiff]=useState<VersionDiff>()
  const [reason,setReason]=useState('')
  const before=runs[older],after=runs[newer]
  const path=(adminPath??'reconciliations')+'/compare/'+before.runId+'/'+after.runId
  async function checkAccount(){
    const current=await request<{userId:string}>('auth/me')
    if(current.userId!==userId)throw Error('Tài khoản đã thay đổi. Hãy tải lại trang.')
  }
  function compare(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    if(disabled)return
    const note=String(new FormData(e.currentTarget).get('reason')??'').trim()
    setDiff(undefined)
    task(async()=>{
      if(adminPath&&note.length<5)throw Error('Nhập lý do có ít nhất 5 ký tự sau khi bỏ khoảng trắng ở hai đầu.')
      await checkAccount()
      const rows=await request<VersionRows>(path,adminPath?{reason:note}:undefined)
      setReason(note)
      setDiff(compareVersions({before,after},rows))
    })
  }
  function download(){
    if(!diff||disabled)return
    task(async()=>{
      const {save,versionReport}=await import('./excel.ts')
      const filename=['VendorCheck',before.code,before.month.slice(0,7),'v'+before.version,'v'+after.version]
        .join('_').replace(/[^\p{L}\p{N}._-]/gu,'-')+'.xlsx'
      await save(versionReport(diff),filename,async()=>{
        await checkAccount()
        if(adminPath)await request(path+'/export',{reason})
      })
    })
  }

  return <section className="versions">
    <div className="version-heading">
      <button className="link" disabled={disabled} onClick={back}><ArrowLeft/>Danh sách phiên</button>
      <span>{before.code} · {before.vendor} · Tháng {before.month.slice(5,7)}/{before.month.slice(0,4)}</span>
    </div>
    <h2><ArrowRightLeft/>So sánh phiên bản</h2>
    <form className="version-picker" onSubmit={compare}>
      <label>Phiên trước<select disabled={disabled} value={older} onChange={e=>{
        const selected=Number(e.target.value)
        setOlder(selected);setNewer(Math.max(newer,selected+1));setDiff(undefined)
      }}>
        {runs.slice(0,-1).map((r,i)=><option key={r.runId} value={i}>{version(r)}</option>)}
      </select></label>
      <ArrowRight aria-hidden="true"/>
      <label>Phiên sau<select disabled={disabled} value={newer} onChange={e=>{
        setNewer(Number(e.target.value));setDiff(undefined)
      }}>
        {runs.map((r,i)=>i>older&&<option key={r.runId} value={i}>{version(r)}</option>)}
      </select></label>
      {adminPath&&<label>Lý do xem và xuất
        <input disabled={disabled} name="reason" required minLength={5} maxLength={300}
          onChange={()=>setDiff(undefined)} placeholder="Hỗ trợ kiểm tra số liệu"/>
      </label>}
      <button className="primary" disabled={disabled}>{disabled?'Đang xử lý…':adminPath?'Ghi nhật ký và so sánh':'So sánh'}</button>
    </form>
    {before.contractId!==after.contractId&&<p className="version-note">Hai phiên dùng bộ giá khác nhau. Bảng này so sánh file gốc. Mở từng phiên để xem tiền theo hợp đồng.</p>}
    {adminPath&&<p className="version-note">Khi mở và khi yêu cầu xuất, hệ thống ghi lý do cho cả hai phiên.</p>}
    {!diff?<p className="version-note">So sánh theo mã nhân viên. Mọi mức tăng giảm đều bằng phiên sau trừ phiên trước.</p>:
      <Changes diff={diff} download={download} disabled={disabled}/>}
  </section>
}

function Changes({diff,download,disabled}:{diff:VersionDiff,download:()=>void,disabled:boolean}){
  const {pair:{before,after},changes,from,to,net,counts,kinds,unchanged,entered,exited}=diff
  const [query,setQuery]=useState('')
  const [filter,setFilter]=useState(0)
  const [expanded,setExpanded]=useState('')
  const [page,setPage]=useState(0)
  function reset(){setExpanded('');setPage(0)}
  const find=query.trim().toLowerCase()
  const shown=changes.filter(c=>c.id.toLowerCase().includes(find)&&
    (!filter || (filter<3?!!c.sides[filter-1]:c.kind===filter-3)))
  const pages=Math.ceil(shown.length/50)
  const heading=['Tất cả',...sources,...changeNames]
  const scope=[entered?'thêm '+entered+' mã':'',exited?'bớt '+exited+' mã':''].filter(Boolean).join(', ')
  return <>
    <div className="version-summary">
      <div><span>Chênh ròng · #{before.version}</span><strong>{fmt(from.paired?from.net:null)} đ</strong>
        <span>{from.paired} mã so tiền</span></div>
      <div><span>Chênh ròng · #{after.version}</span><strong>{fmt(to.paired?to.net:null)} đ</strong>
        <span>{to.paired} mã so tiền</span></div>
      <div><span>Thay đổi chênh ròng</span><strong>{signed(net)} đ</strong>
        <span>#{after.version} trừ #{before.version}</span></div>
    </div>
    <p className="version-note">Chênh ròng là tiền kê trừ tiền công của các mã ghép 1–1 có tiền.
      {net==null&&' Thiếu dữ liệu so tiền ở ít nhất một phiên.'}
      {scope&&<strong> Phiên sau {scope} trong nhóm tính tiền. Chênh ròng của hai phiên có thể bao gồm các mã khác nhau.</strong>}
    </p>
    <div className="version-toolbar">
      <div role="status"><h2>{changes.length?fmt(changes.length)+' mã thay đổi':'Không có thay đổi'}</h2>
        <p>{fmt(unchanged)} mã giữ nguyên · Một mã có thể thay đổi ở cả hai bảng.</p></div>
      <button className="primary version-export" disabled={disabled} onClick={download}><Download/>Xuất Excel chênh lệch</button>
    </div>
    {!!changes.length&&<>
      <div className="version-filters">
        <label className="search"><Search/><input type="search" aria-label="Tìm mã nhân viên" placeholder="Tìm mã nhân viên"
          value={query} onChange={e=>{setQuery(e.target.value);reset()}}/></label>
        <div role="group" aria-label="Lọc thay đổi">{[changes.length,...counts,...kinds].map((count,i)=>
          <button key={heading[i]} aria-pressed={filter===i} onClick={()=>{setFilter(i);reset()}}>
            {heading[i]} · {count}
          </button>)}</div>
      </div>
      <p className="version-note">Chọn mã để xem dòng nguồn. Excel bao gồm tất cả mã thay đổi, kể cả mã đang ẩn do lọc.</p>
      {shown.length?<><div className="scroll">
        <table className="version-table"><thead><tr>{['Mã nhân viên','Bảng công','Bảng kê','Trạng thái','Lệch trước → sau (đ)','Thay đổi (đ)'].map(t=><th key={t}>{t}</th>)}</tr></thead>
          <tbody>{shown.slice(page*50,page*50+50).map(c=><Fragment key={c.id}>
            <tr>
              <td><button className="link" aria-expanded={expanded===c.id} onClick={()=>setExpanded(expanded===c.id?'':c.id)}>
                {c.id}<ChevronDown/></button><div>{changeNames[c.kind]}</div></td>
              {c.sides.map((side,i)=><td key={i}><Summary side={side}/></td>)}
              <td>{status(c.before)}<div>→ {status(c.after)}</div></td>
              <td>{signed(c.before?.delta)} → {signed(c.after?.delta)}</td>
              <td><strong>{signed(c.net)}</strong></td>
            </tr>
            {expanded===c.id&&<tr><td colSpan={6} className="detail"><SourceRows item={c} older={before.version} newer={after.version}/></td></tr>}
          </Fragment>)}</tbody>
        </table>
      </div>
      <div className="version-pages"><span>{shown.length} mã{pages>1&&' · Trang '+(page+1)+'/'+pages}</span>
        {pages>1&&<><button disabled={!page} onClick={()=>{setPage(page-1);setExpanded('')}}>Trước</button>
          <button disabled={page+1===pages} onClick={()=>{setPage(page+1);setExpanded('')}}>Sau</button></>}
      </div></>:<p className="empty">Không có mã phù hợp với bộ lọc.</p>}
    </>}
  </>
}

function Summary({side}:{side:SideChange|null}){
  if(!side)return <span>Giữ nguyên</span>
  const numbers=[side.hours?signed(side.hours)+' giờ':'',side.ot?signed(side.ot)+' OT':'',side.amount?signed(side.amount)+' đ':'']
  return <><em className="warn">{side.label}</em><div>{numbers.filter(Boolean).join(' · ')}</div></>
}

function SourceRows({item,older,newer}:{item:Change,older:number,newer:number}){
  return <div className="version-sources">{sources.map((label,i)=>{
    const key=i===0?'a':'b'
    const side=item.sides[i]
    const values=(rows?:Entry[])=>rows?.length?rows.map(r=>
      <p key={r.row}>Dòng {r.row} · {fmt(r.hours)} giờ thường · {fmt(r.ot)} OT {extraText(r)&&' · '+extraText(r)} · {r.amount==null?'Không so tiền':fmt(r.amount)+' đ'}</p>):<p>Không có dòng</p>
    return <section key={label}><strong>{label} · {side?.label??'Giữ nguyên'}</strong>
      <div><b>#{older}</b><div>{values(item.before?.[key])}</div></div>
      <div><b>#{newer}</b><div>{values(item.after?.[key])}</div></div>
      {side && (side.before.length>1||side.after.length>1)&&<p>Không tự ghép các dòng trùng để tính mức tăng giảm.</p>}
    </section>
  })}</div>
}
