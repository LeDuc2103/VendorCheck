import type {Contract,Run} from './api.ts'
import {rateKeys,type Entry,type Sheet} from './check.ts'
import {monthLabel} from './pricing.ts'

export const CLOUD_SAFE_WIRE_LIMIT=4_400_000
export const MAX_DECOMPRESSED_LIMIT=10_000_000
export const WARN_RAW_BYTES=3_000_000
export const GZIP_THRESHOLD=262_144

export type PreflightCode=
  |'files_period_conflict'
  |'file_period_mismatch'
  |'future_period'
  |'old_period'
  |'outside_contract_range'
  |'existing_open_run'

export type PreflightWarning={
  code:PreflightCode
  severity:'warn'|'info'
  confirm:boolean
  message:string
}

export type PeriodCheckResult={
  warnings:PreflightWarning[]
  suggestedPeriod:string|null
  detected:[string[],string[]]
}

export type PayloadStatus={
  rawBytes:number
  level:'ok'|'warn'|'large'|'blocked'
  message:string
}

export type CompactRow={
  id:string
  hours:number
  ot:number
  amount:number|null
  row:number
  holiday?:number
  night?:number
  regularRate?:number
  otRate?:number
  holidayRate?:number
  nightRate?:number
}

function normalize(text:string){
  return text.toLowerCase().normalize('NFD').replace(/đ/g,'d').replace(/[\u0300-\u036f]/g,'')
}

function ym(year:string|number,month:string|number){
  const y=Number(year),m=Number(month)
  if(!Number.isInteger(y)||y<2000||y>2099||!Number.isInteger(m)||m<1||m>12)return null
  return `${y}-${String(m).padStart(2,'0')}`
}

export function extractPeriodsFromText(text:string):string[]{
  if(!text)return []
  const clean=normalize(text)
  const found=new Set<string>()
  const add=(y:string,m:string)=>{const v=ym(y,m);if(v)found.add(v)}

  // T11-2026, T11/2026, T11.2026, T11_2026, T11 2026, T112026, Thang 11 2026, Thang 11/2026
  for(const m of clean.matchAll(/(?:^|[^a-z0-9])(?:thang|t)\s*0?(1[0-2]|[1-9])(?:[\s._/-]+|(?=20\d{2}))(20\d{2})(?!\d)/g))
    add(m[2],m[1])

  // YYYY-MM, YYYY_MM, YYYY.MM, YYYY/MM (not followed by a day component like YYYY-MM-DD)
  for(const m of clean.matchAll(/(?<!\d)(20\d{2})[-_./](0?[1-9]|1[0-2])(?![-_./]?\d)/g))
    add(m[1],m[2])

  // MM-YYYY, MM_YYYY, MM.YYYY, MM/YYYY (not preceded by a day component like DD-MM-YYYY)
  for(const m of clean.matchAll(/(?<!\d)(?<!\d[-_./])(0?[1-9]|1[0-2])[-_./](20\d{2})(?!\d)/g))
    add(m[2],m[1])

  // Standalone 6-digit YYYYMM (e.g. BangKe_202611.xlsx)
  for(const m of clean.matchAll(/(?<!\d)(20\d{2})(0[1-9]|1[0-2])(?!\d)/g))
    add(m[1],m[2])

  return [...found].sort()
}

export function extractPeriodFromCell(value:unknown):string|null{
  if(value instanceof Date && !Number.isNaN(value.getTime())){
    return ym(value.getUTCFullYear(),value.getUTCMonth()+1)
  }
  if(typeof value==='string'||typeof value==='number'){
    const list=extractPeriodsFromText(String(value).trim())
    return list.length===1?list[0]:null
  }
  return null
}

const periodHeaderNames=new Set([
  'ky','kydoisoat','kyluong','kycong','thang','thangnam','period','month','payperiod','billingmonth'
])

export function isPeriodHeader(header:string){
  const key=normalize(header).replace(/[^a-z0-9]/g,'')
  return periodHeaderNames.has(key)
}

export function detectSheetPeriods(sheet:Sheet|null):string[]{
  if(!sheet)return []
  const found=new Set<string>()
  for(const p of extractPeriodsFromText(sheet.name))found.add(p)
  if(sheet.sheetTitle){
    for(const p of extractPeriodsFromText(sheet.sheetTitle))found.add(p)
  }
  if(sheet.periodHints){
    for(const p of sheet.periodHints)found.add(p)
  }
  return [...found].sort()
}

export function currentVietnamMonth(now=Date.now()):string{
  return new Date(now+7*3600000).toISOString().slice(0,7)
}

function monthIndex(period:string){
  const [y,m]=period.split('-').map(Number)
  return y*12+(m-1)
}

function labelList(list:string[]){
  return list.map(p=>monthLabel(p+'-01')).join(', ')
}

export function checkPeriod(input:{
  period:string
  todayMonth?:string
  files:(Sheet|null)[]
  contracts?:Contract[]
  vendorId?:string
  existingRun?:Run
}):PeriodCheckResult{
  const {period,files,contracts,vendorId,existingRun}=input
  const todayMonth=input.todayMonth??currentVietnamMonth()
  const detected:[string[],string[]]=[detectSheetPeriods(files[0]??null),detectSheetPeriods(files[1]??null)]
  const warnings:PreflightWarning[]=[]
  let suggestedPeriod:string|null=null

  if(detected[0].length>0 && detected[1].length>0){
    const overlap=detected[0].filter(p=>detected[1].includes(p))
    if(overlap.length===0){
      warnings.push({
        code:'files_period_conflict',
        severity:'warn',
        confirm:true,
        message:`Hai tệp Excel có dấu hiệu khác kỳ: Bảng công gợi ý ${labelList(detected[0])}, còn Bảng kê gợi ý ${labelList(detected[1])}. Kiểm tra lại trước khi đối soát.`
      })
    }
  }

  if(/^\d{4}-\d{2}$/.test(period)){
    const chosenLabel=monthLabel(period+'-01')
    const leftMismatch=detected[0].length>0 && !detected[0].includes(period)
    const rightMismatch=detected[1].length>0 && !detected[1].includes(period)
    if(leftMismatch && rightMismatch && detected[0].length===1 && detected[1].length===1 && detected[0][0]===detected[1][0]){
      suggestedPeriod=detected[0][0]
      warnings.push({
        code:'file_period_mismatch',
        severity:'warn',
        confirm:true,
        message:`Cả hai tệp Excel gợi ý kỳ ${monthLabel(suggestedPeriod+'-01')} nhưng bạn đang chọn lưu vào kỳ ${chosenLabel}.`
      })
    }else{
      if(leftMismatch){
        if(!rightMismatch && detected[0].length===1 && detected[1].length===0) suggestedPeriod=detected[0][0]
        warnings.push({
          code:'file_period_mismatch',
          severity:'warn',
          confirm:true,
          message:`Bảng công (${files[0]?.name}) gợi ý kỳ ${labelList(detected[0])} nhưng bạn đang chọn lưu vào kỳ ${chosenLabel}.`
        })
      }
      if(rightMismatch){
        if(!leftMismatch && detected[1].length===1 && detected[0].length===0) suggestedPeriod=detected[1][0]
        warnings.push({
          code:'file_period_mismatch',
          severity:'warn',
          confirm:true,
          message:`Bảng kê (${files[1]?.name}) gợi ý kỳ ${labelList(detected[1])} nhưng bạn đang chọn lưu vào kỳ ${chosenLabel}.`
        })
      }
    }

    const diff=monthIndex(period)-monthIndex(todayMonth)
    if(diff>0){
      warnings.push({
        code:'future_period',
        severity:'warn',
        confirm:true,
        message:`Kỳ đối soát ${chosenLabel} đang ở tương lai so với tháng hiện tại (${monthLabel(todayMonth+'-01')} theo giờ Việt Nam). Kiểm tra lại nếu bạn định đối soát tháng hiện tại hoặc tháng trước.`
      })
    }else if(diff<-12){
      warnings.push({
        code:'old_period',
        severity:'warn',
        confirm:true,
        message:`Kỳ đối soát ${chosenLabel} cách hiện tại hơn 12 tháng. Kiểm tra xem có chọn nhầm năm không.`
      })
    }

    if(vendorId && contracts){
      const active=contracts.filter(c=>!c.isArchived && c.vendorId===vendorId)
      const monthDate=period+'-01'
      const covered=active.some(c=>c.startMonth<=monthDate && monthDate<=c.endMonth)
      if(active.length>0 && !covered){
        const latest=[...active].sort((a,b)=>b.endMonth.localeCompare(a.endMonth))[0]
        warnings.push({
          code:'outside_contract_range',
          severity:'warn',
          confirm:false,
          message:`Nhà thầu có hợp đồng ${latest.code} hiệu lực ${monthLabel(latest.startMonth)} – ${monthLabel(latest.endMonth)}, không phủ kỳ ${chosenLabel}. Kiểm tra lại kỳ đối soát nếu cần áp dụng đơn giá hợp đồng.`
        })
      }
    }

    if(existingRun && (existingRun.state==='Pending' || existingRun.state==='Returned')){
      warnings.push({
        code:'existing_open_run',
        severity:'info',
        confirm:false,
        message:existingRun.state==='Returned'
          ?`Kỳ ${chosenLabel} đang yêu cầu điều chỉnh từ Phiên #${existingRun.version}. Lưu lần này sẽ tạo Phiên #${existingRun.version+1}.`
          :`Kỳ ${chosenLabel} đã có Phiên #${existingRun.version} (Chờ kiểm tra). Lưu lần này sẽ tạo Phiên #${existingRun.version+1}.`
      })
    }
  }

  return {warnings,suggestedPeriod,detected}
}

export function compactRows(rows:Entry[]):CompactRow[]{
  return rows.map(r=>{
    const item:CompactRow={id:r.id,hours:r.hours,ot:r.ot,amount:r.amount,row:r.row}
    if(r.holiday)item.holiday=r.holiday
    if(r.night)item.night=r.night
    for(const k of rateKeys){
      const v=r[k]
      if(v!=null)item[k]=v
    }
    return item
  })
}

export function formatMegabytes(bytes:number):string{
  return (bytes/1_000_000).toLocaleString('vi-VN',{minimumFractionDigits:2,maximumFractionDigits:2})+' MB'
}

export function inspectPayload(factory:Entry[],vendor:Entry[]):PayloadStatus{
  const json=JSON.stringify({factory:compactRows(factory),vendor:compactRows(vendor)})
  const rawBytes=new TextEncoder().encode(json).byteLength
  if(rawBytes>MAX_DECOMPRESSED_LIMIT){
    return {
      rawBytes,
      level:'blocked',
      message:`Dữ liệu đối soát (${formatMegabytes(rawBytes)}) vượt giới hạn tối đa ${formatMegabytes(MAX_DECOMPRESSED_LIMIT)} khi lưu. Hãy rút gọn mã nhân viên, bỏ cột tùy chọn không dùng hoặc tách nhỏ theo nhóm.`
    }
  }
  if(rawBytes>=CLOUD_SAFE_WIRE_LIMIT){
    return {
      rawBytes,
      level:'large',
      message:`Dữ liệu đối soát lớn (${formatMegabytes(rawBytes)}, vượt ngưỡng 4,5 MB chưa nén của cloud). Khi lưu, trình duyệt sẽ tự nén gzip; nếu sau nén vẫn vượt 4,4 MB thì hệ thống sẽ báo dừng trước khi gửi.`
    }
  }
  if(rawBytes>=WARN_RAW_BYTES){
    return {
      rawBytes,
      level:'warn',
      message:`Dữ liệu đối soát khá lớn (${formatMegabytes(rawBytes)}). Hệ thống sẽ tự nén khi gửi để đảm bảo ổn định.`
    }
  }
  return {rawBytes,level:'ok',message:''}
}

export async function encodeUploadBody(data:object,compress:boolean):Promise<{
  body:string|Uint8Array
  compressed:boolean
  rawBytes:number
  wireBytes:number
}>{
  const json=JSON.stringify(data)
  const raw=new TextEncoder().encode(json)
  const rawBytes=raw.byteLength
  if(rawBytes>MAX_DECOMPRESSED_LIMIT){
    throw Error(`Dữ liệu gửi lên (${formatMegabytes(rawBytes)}) vượt giới hạn tối đa ${formatMegabytes(MAX_DECOMPRESSED_LIMIT)} của máy chủ. Hãy rút gọn mã nhân viên, bỏ bớt cột tùy chọn hoặc tách nhỏ tệp.`)
  }
  if(compress && rawBytes>=GZIP_THRESHOLD && typeof CompressionStream!=='undefined'){
    const stream=new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))
    const gzipped=new Uint8Array(await new Response(stream).arrayBuffer())
    if(gzipped.byteLength<rawBytes){
      if(gzipped.byteLength>CLOUD_SAFE_WIRE_LIMIT){
        throw Error(`Dữ liệu gửi lên sau nén (${formatMegabytes(gzipped.byteLength)}) vẫn vượt giới hạn 4,5 MB của máy chủ cloud. Hãy rút gọn mã nhân viên hoặc tách nhỏ tệp trước khi lưu.`)
      }
      return {body:gzipped,compressed:true,rawBytes,wireBytes:gzipped.byteLength}
    }
  }
  if(compress && rawBytes>CLOUD_SAFE_WIRE_LIMIT){
    throw Error(`Dữ liệu gửi lên (${formatMegabytes(rawBytes)}) vượt giới hạn 4,5 MB của máy chủ cloud và trình duyệt hiện không hỗ trợ nén gửi đi. Hãy dùng trình duyệt mới hơn hoặc tách nhỏ tệp trước khi lưu.`)
  }
  return {body:json,compressed:false,rawBytes,wireBytes:rawBytes}
}
