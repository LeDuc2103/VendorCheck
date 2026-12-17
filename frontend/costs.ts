import type {Run} from './api.ts'

export type RunRef=Pick<Run,'runId'|'vendor'|'version'|'month'>
export type Cost=RunRef & Pick<Run,'vendorId'|'code'> & {
  paired:number, factory:string|null, invoiced:string|null, higher:string|null, lower:string|null
}

export function parseThreshold(value:string){
  const text=value.trim()
  return /^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(text)?BigInt(text.replaceAll('.','')):null
}

// The API returns one latest version per vendor and month, including versions without comparable money.
export function costSeries(rows:Cost[],through:string,length:number,vendorId:string,threshold:bigint|null){
  const [year,month]=through.split('-').map(Number)
  const end=(year-1)*12+month-1
  const size=Math.min(length,end+1)
  const filtered=vendorId?rows.filter(r=>r.vendorId===vendorId):rows
  return Array.from({length:size},(_,i)=>{
    const index=end-size+1+i
    const date=String(Math.floor(index/12)+1).padStart(4,'0')+'-'+String(index%12+1).padStart(2,'0')+'-01'
    const ranked=filtered.filter(r=>r.month===date).map(r=>{
      const amounts=r.paired && r.factory!=null && r.invoiced!=null && r.higher!=null && r.lower!=null
        ?{factory:BigInt(r.factory),invoiced:BigInt(r.invoiced),higher:BigInt(r.higher),lower:BigInt(r.lower)}:null
      return {run:r,amounts,alert:!!amounts && threshold!==null && amounts.higher>threshold}
    }).sort((a,b)=>{
      const x=a.amounts?.higher??-1n,y=b.amounts?.higher??-1n
      return x===y?a.run.code.localeCompare(b.run.code,'vi'):x>y?-1:1
    })
    let factory=0n,invoiced=0n,higher=0n,paired=0,compared=0,alerts=0
    for(const item of ranked){
      if(!item.amounts)continue
      paired+=item.run.paired
      compared++
      factory+=item.amounts.factory
      invoiced+=item.amounts.invoiced
      higher+=item.amounts.higher
      if(item.alert) alerts++
    }
    const totals=compared?{factory,invoiced,higher,net:invoiced-factory}:null
    return {date,totals,paired,compared,ranked,alerts}
  })
}
