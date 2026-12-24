import {useEffect,useState} from 'react'
import {RefreshCw,Trash2,UserRoundPlus} from 'lucide-react'
import {request} from './api.ts'
import {sources,interests,type Source,type Interest} from './trials.ts'

const route='admin/trial-requests'
const statuses={New:'Mới',Contacted:'Đã liên hệ',Granted:'Đã cấp Trial',Closed:'Đã đóng'}
type Status=keyof typeof statuses
type Lead={id:string,company:string,contact:string,email:string,phone:string,status:Status,source:Source,interest:Interest,
  createdAt:string,tenantId:string|null}
type Inbox={items:Lead[],counts:{status:Status,source:Source,count:number}[]}
type Props={task:(action:()=>Promise<void>)=>Promise<void>,grant:(path:string,body:object)=>void,accounts:(id:string)=>void}

export function TrialsAdmin({task,grant,accounts}:Props){
  const [status,setStatus]=useState('')
  const [source,setSource]=useState('')
  const [page,setPage]=useState(1)
  const [revision,setRevision]=useState(0)
  const [data,setData]=useState<Inbox>()
  const [error,setError]=useState('')
  const refresh=()=>setRevision(v=>v+1)
  useEffect(()=>{
    const abort=new AbortController()
    const query=new URLSearchParams({page:String(page)})
    if(status)query.set('status',status)
    if(source)query.set('source',source)
    setData(undefined);setError('')
    request<Inbox>(route+'?'+query,undefined,{signal:abort.signal}).then(result=>{
      if(abort.signal.aborted)return
      if(page>1&&!result.items.length)setPage(page-1)
      else setData(result)
    }).catch(e=>{if(!abort.signal.aborted)setError(e.message)})
    return ()=>abort.abort()
  },[page,source,status,revision])
  function act(lead:Lead,action:string){
    const path=route+'/'+lead.id,body={from:lead.status,action}
    if(action==='Grant'){
      if(confirm('Đã xác minh '+lead.contact+' được đại diện cho '+lead.company+'?\n\nTạo doanh nghiệp Trial 14 ngày và cấp quyền Chủ doanh nghiệp cho '+lead.email+' · '+lead.phone+'? Mật khẩu tạm chỉ hiện một lần.'))
        grant(path,body)
      return
    }
    if(action==='Delete'&&!confirm('Xóa vĩnh viễn yêu cầu của '+lead.company+'? Doanh nghiệp và tài khoản đã cấp vẫn giữ nguyên.'))return
    if(action==='Closed'&&!confirm('Đóng yêu cầu của '+lead.company+'? Sau khi đóng sẽ không thể cấp Trial từ yêu cầu này.'))return
    void task(async()=>{await request(path,body);refresh()})
  }
  function count(state:string,channel:string){
    return data?.counts.filter(c=>(!state||c.status===state)&&(!channel||c.source===channel))
      .reduce((sum,c)=>sum+c.count,0)??0
  }
  const total=count(status,source)
  return <section className="trial-inbox">
    <p>Chỉ cấp Trial sau khi xác minh người đại diện. Yêu cầu lưu 90 ngày, tách riêng khỏi dữ liệu doanh nghiệp.</p>
    <div className="counters">{Object.entries(statuses).map(([key,label])=>
      <article key={key}><small>{label}</small><strong>{data?count(key,source):'–'}</strong></article>)}</div>
    <div className="record">
      <label>Nguồn khách<select value={source} onChange={e=>{setSource(e.target.value);setPage(1)}}>
        <option value="">Tất cả các nguồn</option>{Object.entries(sources).map(([key,label])=>
          <option value={key} key={key}>{label} ({count('',key)})</option>)}</select></label>
      <label>Trạng thái<select value={status} onChange={e=>{setStatus(e.target.value);setPage(1)}}>
        <option value="">Tất cả trạng thái</option>{Object.entries(statuses).map(([key,label])=>
          <option value={key} key={key}>{label}</option>)}</select></label>
      <button onClick={refresh}><RefreshCw/>Tải lại</button>
    </div>
    {error?<p role="alert">{error}</p>:!data?<p role="status">Đang tải yêu cầu…</p>:
      !data.items.length?<article>Chưa có yêu cầu phù hợp.</article>:<>
      {data.items.map(lead=><article key={lead.id}>
        <small>{statuses[lead.status]} · {sources[lead.source]} · {interests[lead.interest]}</small>
        <h2>{lead.company}</h2>
        <p>{lead.contact} · {new Date(lead.createdAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})} (giờ Việt Nam)</p>
        <div className="buttons"><a href={'mailto:'+encodeURIComponent(lead.email)}>{lead.email}</a>
          <a href={'tel:'+lead.phone}>{lead.phone}</a></div>
        <div className="buttons">
          {lead.status==='New'&&<button onClick={()=>act(lead,'Contacted')}>Đánh dấu đã liên hệ</button>}
          {(lead.status==='New'||lead.status==='Contacted')&&<>
            <button className="primary" onClick={()=>act(lead,'Grant')}><UserRoundPlus/>Duyệt và cấp Trial</button>
            <button onClick={()=>act(lead,'Closed')}>Đóng yêu cầu</button></>}
          {lead.tenantId&&<button onClick={()=>accounts(lead.tenantId!)}>Xem tài khoản</button>}
          <button className="danger" onClick={()=>act(lead,'Delete')}><Trash2/>Xóa yêu cầu</button>
        </div>
      </article>)}
      <div className="buttons"><button disabled={page===1} onClick={()=>setPage(page-1)}>Trang trước</button>
        <span>Trang {page}/{Math.ceil(total/20)} · {total} yêu cầu</span>
        <button disabled={page*20>=total} onClick={()=>setPage(page+1)}>Trang sau</button></div>
    </>}
  </section>
}
