export const fields = ['Mã nhân viên','Giờ thường','Giờ tăng ca','Thành tiền (đ)']
export const extraFields=['Giờ ngày lễ','Giờ ca đêm','Đơn giá thường','Đơn giá tăng ca','Đơn giá ngày lễ','Phụ cấp đêm']
export const rateKeys=['regularRate','otRate','holidayRate','nightRate'] as const
export type HoursAndRates={holiday?:number,night?:number} & Partial<Record<typeof rateKeys[number],number|null>>
export type Entry = HoursAndRates & {id:string,hours:number,ot:number,amount:number|null,row:number}
export type Sheet = { name:string, headers:string[], rows:{row:number, cells:unknown[]}[], sheetTitle?:string, periodHints?:string[] }
export const statuses = ['Khớp','Chênh lệch','Thiếu bảng công','Thiếu bảng kê','Trùng mã']
export const aliases = [
  ['manhanvien','manv','msnv','employeeid'],
  ['giothuong','giolam','giohanhchinh','normalhours'],
  ['giotangca','tangca','ot','othours'],
  ['thanhtien','thanhtiend','tongtien','amount']
]
const extraAliases=[
  ['giongayle','giole','holidayhours'],['giocadem','giodem','nighthours'],
  ['dongiathuong','dongiagiothuong','regularrate'],['dongiatangca','dongiaot','otrate'],
  ['dongiangayle','dongiale','holidayrate'],['phucapdem','phucapcadem','phucapdemdgio','dongiaphucapdem','nightrate']
]
export function extraValues(row:HoursAndRates){
  return [row.holiday??0,row.night??0,...rateKeys.map(k=>row[k]??null)]
}
export function extraText(row:HoursAndRates){
  return extraValues(row).map((v,i)=>v==null||(!v&&i<2)?'':extraFields[i]+' '+v.toLocaleString('vi-VN')).filter(Boolean).join(' · ')
}
export function suggest(sheet:Sheet,source?:'factory'|'vendor') {
  const headers=sheet.headers.map(h=>h.toLowerCase().normalize('NFD').replace(/đ/g,'d').replace(/[^a-z0-9]/g,''))
  const columns=source?[...aliases,...extraAliases.slice(0,source==='factory'?2:6)]:aliases
  return columns.map(list=>{
    const matches=headers.flatMap((h,i)=>list.includes(h)?[i]:[])
    return matches.length===1?matches[0]:-1
  })
}

export function entries(sheet:Sheet, map:number[]):Entry[] {
  const selected=map.filter(n=>n>=0)
  if(![4,6,10].includes(map.length) || map.slice(0,3).includes(-1) || new Set(selected).size!==selected.length)
    throw Error(sheet.name+' · Chọn đủ cột bắt buộc và không dùng lại cùng một cột.')
  if(!sheet.rows.length) throw Error(sheet.name+' · Không có dữ liệu.')
  return sheet.rows.map(({row,cells})=>{
    const prefix=sheet.name+' · Dòng '+row+' · '
    const raw=cells[map[0]]
    if((typeof raw!=='string' && !(typeof raw==='number' && Number.isSafeInteger(raw))) || !String(raw).trim())
      throw Error(prefix+'Mã nhân viên trống hoặc không hợp lệ.')
    function number(index:number) {
      const val=cells[map[index]]
      const str=String(val).trim()
      const money=index===3||index>=6
      if(!(money ? /^\d{1,12}$/ : /^\d{1,4}([,.]\d{1,2})?$/).test(str))
        throw Error(prefix+(fields[index]??extraFields[index-4])+' không hợp lệ. Nhập số không âm, không phân cách hàng nghìn.')
      return Number(str.replace(',','.'))
    }
    const result:Entry={id:String(raw).trim(),hours:number(1),ot:number(2),amount:map[3]<0?null:number(3),row}
    if(map[4]>=0)result.holiday=number(4)
    if(map[5]>=0)result.night=number(5)
    const fixed=(n=0)=>Math.round(n*100)
    if(fixed(result.night)>fixed(result.hours)+fixed(result.ot)+fixed(result.holiday))
      throw Error(prefix+'Giờ đêm không được vượt tổng giờ thường, tăng ca và ngày lễ.')
    rateKeys.forEach((key,i)=>{
      if(map[6+i]>=0&&String(cells[map[6+i]]??'').trim()!=='') result[key]=number(6+i)
    })
    return result
  })
}

function group(rows:Entry[]) {
  const result=new Map<string,Entry[]>()
  for(const item of rows) {
    if(!result.has(item.id)) result.set(item.id,[])
    result.get(item.id)!.push(item)
  }
  return result
}
export function compare(factory:Entry[],vendor:Entry[]) {
  const left=group(factory), right=group(vendor)
  return [...new Set([...left.keys(),...right.keys()])].map(id=>{
    const a=left.get(id)??[], b=right.get(id)??[]
    const x=a.length===1?a[0]:undefined, y=b.length===1?b[0]:undefined
    const delta=x?.amount!=null && y?.amount!=null ? y.amount-x.amount : null
    const diffs:string[]=[]
    if(x && y) {
      if(x.hours!==y.hours) diffs.push('Giờ thường')
      if(x.ot!==y.ot) diffs.push('Tăng ca')
      if((x.holiday??0)!==(y.holiday??0)) diffs.push('Giờ ngày lễ')
      if((x.night??0)!==(y.night??0)) diffs.push('Giờ ca đêm')
      if(delta) diffs.push('Tiền')
    }
    const status=a.length>1||b.length>1?4:!x?2:!y?3:diffs.length?1:0
    return {id,a,b,x,y,delta,status,reason:diffs.join(', ')}
  })
}
export type Result=ReturnType<typeof compare>[number]
export function summarize(rows:Result[]){
  const counts=statuses.map(()=>0)
  let higher=0n, lower=0n, paired=0
  for(const row of rows){
    counts[row.status]++
    if(row.delta===null) continue
    paired++
    if(row.delta>0) higher+=BigInt(row.delta)
    else lower-=BigInt(row.delta)
  }
  return {counts,paired,higher,lower,net:higher-lower}
}
export function filterRows(rows:Result[],status:number,query:string){
  const key=query.trim().toLowerCase()
  return rows.filter(r=>(status===-1 || (status===-2?r.status!==0:r.status===status)) && r.id.toLowerCase().includes(key))
}
export const samples:Sheet[]=[
  { name:'Bảng công mẫu.xlsx',headers:fields,rows:[
    ['NV001',176,12,8200000],['NV002',168,8,7650000],['NV003',160,0,7000000],
    ['NV004',176,4,7950000],['NV005',172,6,7800000],['NV006',168,2,7340000]
  ].map((cells,i)=>({cells,row:i+2})) },
  { name:'Bảng kê mẫu.xlsx',headers:['MSNV','Giờ làm','OT','Tổng tiền'],rows:[
    ['NV001',176,14,8350000],['NV002',168,8,7650000],['NV003',156,0,6820000],
    ['NV004',176,4,7950000],['NV005',172,6,7800000],['NV005',172,6,7800000],
    ['NV007',80,0,3500000]
  ].map((cells,i)=>({cells,row:i+2})) }
]
