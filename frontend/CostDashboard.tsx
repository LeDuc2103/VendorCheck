import {useEffect,useMemo,useState,type CSSProperties} from 'react'
import {ArrowUpRight,Bell,CalendarDays,ChartColumn,ChevronRight} from 'lucide-react'
import {request,type Run} from './api.ts'
import {costSeries,parseThreshold,type Cost,type RunRef} from './costs.ts'
import './costs.css'

// Kept only while the account is signed in. Admin thresholds are separate for each company.
export function useCostThreshold(scope='owner'){
  const [limits,setLimits]=useState<Record<string,string>>({})
  return {limit:limits[scope]??'0',setLimit:(value:string)=>setLimits(old=>({...old,[scope]:value}))}
}

type Props=ReturnType<typeof useCostThreshold> & {runs:Run[],adminPath?:string,disabled:boolean,open:(r:RunRef)=>void}
type Series=ReturnType<typeof costSeries>
const money=(n?:bigint|null)=>n==null?'—':n.toLocaleString('vi-VN')+' đ'
const period=(s:string)=>s.slice(5,7)+'/'+s.slice(0,4)
const scale=new Intl.NumberFormat('vi-VN',{notation:'compact',maximumFractionDigits:1})

function Trend({series,active,choose}:{series:Series,active:string,choose:(s:string)=>void}){
  let max=0n
  for(const {totals} of series){
    if(!totals)continue
    if(totals.factory>max)max=totals.factory
    if(totals.invoiced>max)max=totals.invoiced
  }
  // Round only axis labels and display heights, never the underlying VND.
  const step=10n**BigInt(Math.max(0,String(max).length-2))
  const ceiling=((max+step*2n-1n)/(step*2n))*step*2n
  const bar=(n:bigint)=>({'--size':n>0n?Math.max(1,Number(n*1000n/ceiling)/10)+'%':'0%'} as CSSProperties)
  return <article className="cost-trend">
    <div className="line"><h2><ChartColumn/>Chi phí theo tháng</h2>
      <div className="cost-legend"><span>Bảng công</span><span>Bảng kê</span></div></div>
    <div className="cost-plot">
      <div className="cost-axis" aria-hidden="true"><span>{ceiling?scale.format(ceiling):''}</span>
        <span>{ceiling?scale.format(ceiling/2n):''}</span><span>0 đ</span></div>
      <div className="cost-columns">{series.map(({date,totals,ranked,alerts})=>{
        const description=period(date)+' · '+(totals?'Công '+money(totals.factory)+' · Kê '+money(totals.invoiced)
          +' · '+alerts+' nhà thầu vượt ngưỡng':ranked.length?'Chưa so được tiền':'Chưa có dữ liệu')
        return <button key={date} type="button" aria-label={description} title={description}
          aria-pressed={active===date} onClick={()=>choose(date)}>
          <span className="cost-bars">{totals?<><i style={bar(totals.factory)}/>
            <i style={bar(totals.invoiced)}/>{!totals.factory&&!totals.invoiced&&'0'}</>:'—'}</span>
          <span className="cost-month">{date.slice(5,7)}/{date.slice(2,4)}{alerts>0&&<i/>}</span>
        </button>
      })}</div>
    </div>
    <p>Chọn tháng để xem xếp hạng. <i className="cost-dot"/> Có nhà thầu vượt ngưỡng.</p>
  </article>
}

export function CostDashboard({runs,adminPath,disabled,open,limit,setLimit}:Props){
  const months=useMemo(()=>Array.from(new Set(runs.map(r=>r.month))).sort().reverse(),[runs])
  const [end,setEnd]=useState('')
  const through=months.includes(end)?end:months[0]
  const [length,setLength]=useState(6)
  const [selected,setSelected]=useState('')
  const [vendor,setVendor]=useState('')
  const [onlyAlerts,setOnlyAlerts]=useState(false)
  const [rows,setRows]=useState<Cost[]>()
  const [error,setError]=useState('')
  const [retry,setRetry]=useState(0)
  const path=(adminPath??'reconciliations')+'/costs?through='+through
  useEffect(()=>{
    if(!through)return
    let current=true
    setRows(undefined)
    setError('')
    request<Cost[]>(path).then(data=>{
      if(current)setRows(data)
    }).catch(e=>{
      if(current)setError(e instanceof Error?e.message:'Không tải được chi phí.')
    })
    return ()=>{current=false}
  },[path,through,runs,retry])

  const threshold=parseThreshold(limit)
  const vendors=useMemo(()=>Array.from(new Map(runs.map(r=>[r.vendorId,r])).values())
    .sort((a,b)=>a.code.localeCompare(b.code,'vi')),[runs])
  const series=useMemo(()=>rows&&through?costSeries(rows,through,length,vendor,threshold):[],
    [rows,through,length,vendor,threshold])
  const current=series.find(s=>s.date===selected)??series.at(-1)
  const totals=current?.totals
  const list=current?.ranked.filter(r=>!onlyAlerts||threshold===null||r.alert)??[]
  if(!through)return <article className="cost-empty"><ChartColumn/><h2>Chưa có kỳ đối soát</h2>
    <p>{adminPath?'Doanh nghiệp này chưa lưu phiên đối soát nào.':
      'Chọn Nhập dữ liệu, ghép cột tiền ở cả hai bảng và lưu kỳ đầu tiên. Dữ liệu mẫu dùng thử không được tính.'}</p></article>

  return <section className="costs" aria-label="Chi phí theo tháng">
    <div className="cost-filters">
      <label>Nhà thầu<select value={vendor} onChange={e=>setVendor(e.target.value)}>
        <option value="">Tất cả nhà thầu</option>
        {vendors.map(v=><option value={v.vendorId} key={v.vendorId}>{v.code} · {v.vendor}</option>)}
      </select></label>
      <label>Khoảng thời gian<select value={length} onChange={e=>{setLength(Number(e.target.value));setSelected('')}}>
        {[3,6,12].map(n=><option value={n} key={n}>{n} tháng</option>)}
      </select></label>
      <label>Đến hết tháng<select value={through} onChange={e=>{setEnd(e.target.value);setSelected('')}}>
        {months.map(s=><option key={s} value={s}>{period(s)}</option>)}
      </select></label>
    </div>
    {error?<aside role="alert">{error}<button onClick={()=>setRetry(n=>n+1)}>Thử lại</button></aside>:
      !current?<p role="status">Đang tính chi phí…</p>:<>
      <div className="cost-period" aria-live="polite"><CalendarDays/>Tháng {period(current.date)}
        <span>{current.ranked.length===0?'Chưa có phiên đối soát':!totals?'Chưa có mã ghép 1–1 đủ tiền ở cả hai bảng':
          current.paired.toLocaleString('vi-VN')+' mã ghép 1–1 có tiền · '+current.compared+'/'+current.ranked.length+' nhà thầu có thể so tiền'}</span>
      </div>
      <div className="cost-metrics">
        <article><span>Tiền bảng công</span><strong>{money(totals?.factory)}</strong></article>
        <article><span>Tiền bảng kê</span><strong>{money(totals?.invoiced)}</strong></article>
        <article><span>Phần kê cao hơn <ArrowUpRight/></span><strong>{money(totals?.higher)}</strong></article>
        <article><span>Chênh lệch ròng</span><strong>{totals&&totals.net>0n?'+':''}{money(totals?.net)}</strong></article>
      </div>
      <div className="cost-charts">
        <Trend series={series} active={current.date} choose={setSelected}/>
        <article className="cost-watch">
          <h2><Bell/>Cảnh báo kê cao</h2>
          <label>Ngưỡng mỗi nhà thầu (đ)
            <input inputMode="numeric" value={limit} maxLength={30} aria-invalid={threshold===null}
              onFocus={e=>e.currentTarget.select()} onChange={e=>setLimit(e.target.value)}
              onBlur={()=>{if(threshold!==null)setLimit(threshold.toLocaleString('vi-VN'))}}/>
          </label>
          {threshold===null?<p role="alert">Nhập số đồng nguyên từ 0 trở lên, ví dụ 100.000.</p>:
          <div role="status" className={current.alerts?'over':''}>{totals?
            <><strong>{current.alerts}</strong> nhà thầu vượt {money(threshold)}</>:'Chưa đủ dữ liệu so tiền'}</div>}
          <p>Tính riêng phần kê cao của từng mã trong tháng, không trừ phần kê thấp. Bằng ngưỡng thì không cảnh báo.</p>
        </article>
      </div>
      <article className="cost-rank">
        <div className="line"><h2>Xếp hạng nhà thầu · {period(current.date)}</h2>
          <label><input type="checkbox" checked={onlyAlerts&&threshold!==null} disabled={threshold===null}
            onChange={e=>setOnlyAlerts(e.target.checked)}/>Chỉ hiện vượt ngưỡng</label></div>
        {!list.length?<p className="empty">{current.ranked.length?'Không có nhà thầu vượt ngưỡng.':'Chưa có dữ liệu trong tháng đã chọn.'}</p>:
        <div className="scroll"><table><thead><tr><th>Hạng</th><th>Nhà thầu</th><th>Mã so tiền</th>
          <th aria-sort="descending">Kê cao hơn ↓</th><th>Kê thấp hơn</th><th>Chênh ròng</th><th>Phiên mới nhất</th></tr></thead>
          <tbody>{list.map(({run,amounts,alert},index)=><tr key={run.runId}>
            <td>{amounts?index+1:'—'}</td>
            <td><strong>{run.vendor}</strong><div>{run.code}{!amounts&&' · Chưa so được tiền'}</div></td>
            <td data-label="Mã so tiền">{run.paired.toLocaleString('vi-VN')}</td>
            <td data-label="Kê cao hơn"><strong>{money(amounts?.higher)}</strong>{alert&&<div><em className="warn">Vượt ngưỡng</em></div>}</td>
            <td data-label="Kê thấp hơn">{money(amounts?.lower)}</td><td data-label="Chênh ròng">{money(amounts?amounts.invoiced-amounts.factory:null)}</td>
            <td><button className="link" aria-label={'Xem phiên '+run.version+' của '+run.vendor} disabled={disabled} onClick={()=>open(run)}>Xem #{run.version}<ChevronRight/></button></td>
          </tr>)}</tbody>
        </table></div>}
        <p>Chỉ tính phiên mới nhất của mỗi nhà thầu trong tháng. Loại mã trùng, thiếu một bên hoặc không có tiền. Dấu — nghĩa là chưa đủ dữ liệu.
          {adminPath&&' Mở chi tiết cần lý do và được ghi nhật ký.'}</p>
      </article>
    </>}
  </section>
}
