import {changeNames,sources,type VersionDiff} from './versions.ts'
import ExcelJS from 'exceljs'
import type {Review} from './api.ts'
import {roleNames} from './approval.ts'
import {analyzePayables,dueLabel,formatDate,payableStatusNames,type PayableItem,type PaymentTranche} from './payables.ts'
import {monthLabel,rateLabel,reviewedRows} from './pricing.ts'
import {extractPeriodFromCell,isPeriodHeader} from './preflight.ts'
import { summarize, statuses, extraFields,extraValues,type Result, type Sheet } from './check.ts'

export async function read(name:string,bytes:ArrayBuffer):Promise<Sheet>{
  if(!/\.xlsx$/i.test(name)||bytes.byteLength>5*1024*1024) throw Error('Chọn file .xlsx tối đa 5 MB.')
  const book=new ExcelJS.Workbook()
  await book.xlsx.load(bytes)
  const sheet=book.worksheets[0]
  if(!sheet || sheet.rowCount>10001 || sheet.columnCount>80)
    throw Error('Sheet đầu cần tối đa 10.000 dòng dữ liệu và 80 cột.')
  const headers=Array.from({length:sheet.columnCount},(_,i)=>sheet.getRow(1).getCell(i+1).text.trim())
  if(!headers.some(Boolean)) throw Error('Dòng 1 phải là tiêu đề.')
  const periodCols=headers.flatMap((h,i)=>isPeriodHeader(h)?[i]:[])
  const hintSet=new Set<string>()
  const rows:Sheet['rows']=[]
  sheet.eachRow((line,row)=>{
    if(row>1){
      const cells=(line.values as unknown[]).slice(1)
      rows.push({row,cells})
      for(const col of periodCols){
        const p=extractPeriodFromCell(cells[col])
        if(p)hintSet.add(p)
      }
    }
  })
  const periodHints=hintSet.size>0?[...hintSet].sort():undefined
  return {name,headers,rows,sheetTitle:sheet.name,periodHints}
}

function addSheet(book:ExcelJS.Workbook,title:string,headers:string[],rows:unknown[][]){
  const sheet=book.addWorksheet(title,{views:[{state:'frozen',ySplit:1,xSplit:1}]})
  sheet.addRow(headers)
  sheet.addRows(rows)
  sheet.columns.forEach((col,i)=>{col.width=Math.max(20,headers[i].length+6)})
  sheet.getRow(1).eachCell(cell=>{
    cell.font={bold:true,color:{argb:'FFFFFFFF'}}
    cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF115E59'}}
  })
  sheet.autoFilter={from:{row:1,column:1},to:{row:1,column:headers.length}}
  sheet.getRow(1).height=24
  return sheet
}

export function workbook(title:string,headers:string[],rows:unknown[][]){
  const book=new ExcelJS.Workbook()
  addSheet(book,title,headers,rows)
  return book
}

export function report(data:Result[],names:string[],vendor="",period="",review:Review|null=null){
  const book=workbook('Đối soát',['Mã nhân viên','Trạng thái','Khoản lệch','Dòng công','Dòng kê',
    'Giờ công','Giờ kê','OT công','OT kê','Tiền công','Tiền kê','Kê trừ công (đ)'],
    data.map(({id,status,reason,a,b,x,y,delta})=>[id,statuses[status],reason,a.map(i=>i.row).join(', '),b.map(i=>i.row).join(', '),
      x?.hours,y?.hours,x?.ot,y?.ot,x?.amount,y?.amount,delta]))
  const stats=summarize(data)
  const money=(n:bigint)=>stats.paired?n.toString():'—'
  book.addWorksheet('Nguồn').addRows([
    ['Bảng công',names[0]],['Bảng kê',names[1]],['Nhà thầu',vendor],['Kỳ',period],
    ['Số mã xuất',data.length],['Mã so tiền',stats.paired],['Kê cao hơn (đ)',money(stats.higher)],
    ['Kê thấp hơn (đ)',money(stats.lower)],['Chênh ròng (đ)',money(stats.net)]
  ])
  const details=book.addWorksheet('Dòng gốc')
  details.addRow(['Mã nhân viên','Nguồn','Dòng Excel','Giờ thường','Tăng ca','Thành tiền',...extraFields])
  for(const {id,a,b} of data){
    for(const row of a) details.addRow([id,'Bảng công',row.row,row.hours,row.ot,row.amount,...extraValues(row)])
    for(const row of b) details.addRow([id,'Bảng kê',row.row,row.hours,row.ot,row.amount,...extraValues(row)])
  }
  const sources=book.getWorksheet('Nguồn')!
  if(review){
    const c=review.contract
    const list=reviewedRows(data,review)
    const sum=(get:(row:typeof list[number])=>bigint)=>list.reduce((sum,r)=>sum+get(r),0n)
    const paid=list.length&&list[0].supplier.amount!=null
    sources.addRows([['Số hợp đồng',c.code],['Áp dụng từ',c.startMonth.slice(0,7)],['Đến hết',c.endMonth.slice(0,7)],
      ['Giá theo giờ',rateLabel(c)],['Mã tính theo hợp đồng',list.length],
      ['Theo giờ nhà máy (đ)',list.length?exact(sum(r=>BigInt(r.line.expected))):null],
      ['Đề nghị (đ)',paid?exact(sum(r=>BigInt(r.supplier.amount!))):null],
      ['Đề nghị cao hơn (đ)',paid?exact(sum(r=>BigInt(r.line.delta!)>0n?BigInt(r.line.delta!):0n)):null],
      ['Đề nghị thấp hơn (đ)',paid?exact(sum(r=>BigInt(r.line.delta!)<0n?-BigInt(r.line.delta!):0n)):null]])
    addSheet(book,'Kiểm tra hợp đồng',['Mã nhân viên','Giờ thường công','OT công','Giờ lễ công','Giờ đêm công',
      'Theo hợp đồng (đ)','Đề nghị (đ)','Chênh lệch (đ)','Cảnh báo',...extraFields.slice(2).map(h=>h+' kê'),
      ...extraFields.slice(2).map(h=>h+' HĐ')],list.map(({line,factory:x,supplier:y,flags})=>[
        line.id,x.hours,x.ot,x.holiday??0,x.night??0,exact(BigInt(line.expected)),y.amount,
        exact(line.delta==null?null:BigInt(line.delta)),flags.join(' · ')||'Khớp hợp đồng',
        y.regularRate,y.otRate,y.holidayRate,y.nightRate,c.regularRate,c.otRate,c.holidayRate,c.nightRate]))
  }else sources.addRow(['Hợp đồng','Không áp dụng'])
  for(const sheet of book.worksheets.slice(1))sheet.columns.forEach(c=>{c.width=26})
  sources.getColumn(2).width=46
  sources.getColumn(2).alignment={wrapText:true}
  if(review){
    sources.getRow(13).height=54
    book.getWorksheet('Kiểm tra hợp đồng')!.getColumn(9).width=56
  }
  return book
}

// Excel preserves only 15 significant digits in numeric cells.
function exact(value:bigint|null){
  return value===null?null:value>999999999999999n||value< -999999999999999n?value.toString():Number(value)
}

export function versionReport(diff:VersionDiff){
  const {pair:{before,after},changes,counts,kinds,unchanged,from,to,net,entered,exited}=diff
  const old='#'+before.version,next='#'+after.version
  const book=new ExcelJS.Workbook()
  const total=addSheet(book,'Tổng quan',['So sánh phiên bản',old,next,'Sau trừ trước'],[
    ['Nhà thầu',before.code+' · '+before.vendor],
    ['Kỳ đối soát',before.month.slice(0,7)],
    ['Chênh ròng (đ)',exact(from.paired?from.net:null),exact(to.paired?to.net:null),exact(net)],
    ['Mã đủ điều kiện so tiền',from.paired,to.paired,to.paired-from.paired],
    ['Thay đổi phạm vi so tiền','Thêm '+entered+' mã','Bớt '+exited+' mã'],
    ['Mã thay đổi',changes.length],['Mã giữ nguyên',unchanged],
    ...changeNames.map((name,i)=>[name,kinds[i]]),
    ...sources.map((name,i)=>[name+' thay đổi',counts[i]]),
    ['Cách tính','Chênh ròng mỗi phiên bằng tiền kê trừ tiền công của các mã ghép 1–1 có tiền.'],
    ['Phạm vi','Một mã có thể đổi ở cả hai bảng. Ô trống là thiếu dữ liệu hoặc không thể tính.'],
    ['Trùng mã','Xem từng dòng ở trang Dòng nguồn. Không tự ghép dòng trùng.'],
    ['Chênh ròng từng mã','Chỉ tính thay đổi khi mã đủ điều kiện ở cả hai phiên.']
  ])
  if(before.contractId!==after.contractId)total.addRow(['Bộ giá thay đổi','Mở từng phiên để xem căn cứ tính theo hợp đồng.'])
  total.autoFilter=undefined
  total.getColumn(1).width=32
  for(const c of [2,3,4])total.getColumn(c).width=24
  for(const r of [2,14,15,16,17]){
    total.mergeCells(r,2,r,4)
    total.getCell(r,2).alignment={wrapText:true,vertical:'middle'}
    total.getRow(r).height=r===2?54:34
  }
  const integer='#,##0;[Red]-#,##0;0'
  for(const i of [2,3,4])total.getCell(4,i).numFmt=integer
  const summary=addSheet(book,'Chênh lệch',['Mã nhân viên','Loại thay đổi','Bảng công','Bảng kê',
    'Trạng thái '+old,'Trạng thái '+next,'Lệch '+old+' (đ)','Lệch '+next+' (đ)','Thay đổi lệch (đ)'],
    changes.map(c=>[c.id,changeNames[c.kind],...c.sides.map(x=>x?.label??'Giữ nguyên'),
      c.before?statuses[c.before.status]:'Không có mã',c.after?statuses[c.after.status]:'Không có mã',
      c.before?.delta,c.after?.delta,c.net]))
  for(const i of [3,4])summary.getColumn(i).width=35
  for(const i of [7,8,9])summary.getColumn(i).numFmt=integer
  sources.forEach((source,i)=>{
    const rows=changes.flatMap(c=>{
      const side=c.sides[i]
      if(!side)return []
      const {old:a,next:b}=side
      return [[c.id,side.label,a?.hours,b?.hours,side.hours,a?.ot,b?.ot,side.ot,
        a?.amount,b?.amount,side.amount,side.before.length,side.after.length,
        ...(a?extraValues(a):Array(6).fill(null)),...(b?extraValues(b):Array(6).fill(null))]]
    })
    const sheet=addSheet(book,source,['Mã nhân viên','Thay đổi','Giờ '+old,'Giờ '+next,'Tăng giảm giờ',
      'OT '+old,'OT '+next,'Tăng giảm OT','Tiền '+old+' (đ)','Tiền '+next+' (đ)','Tăng giảm (đ)',
      'Số dòng '+old,'Số dòng '+next,...extraFields.map(h=>h+' '+old),...extraFields.map(h=>h+' '+next)],rows)
    sheet.getColumn(2).width=36
    for(const n of [9,10,11])sheet.getColumn(n).numFmt=integer
  })
  const source=addSheet(book,'Dòng nguồn',['Mã nhân viên','Phiên bản','Nguồn','Dòng Excel','Giờ thường','Tăng ca','Tiền (đ)',...extraFields],[])
  for(const c of changes){
    for(const [index,r] of [c.before,c.after].entries()){
      if(!r)continue
      for(const [i,items] of [r.a,r.b].entries())for(const item of items)
        source.addRow([c.id,index?next:old,sources[i],item.row,item.hours,item.ot,item.amount,...extraValues(item)])
    }
  }
  source.getColumn(7).numFmt=integer
  return book
}

export function payableReport(
  items:PayableItem[],
  payments:PaymentTranche[],
  today:string,
  company='',
  scopeLabel='Tất cả kỳ công nợ'
){
  const {views,totals,byVendor}=analyzePayables(items,today)
  const itemByRun=new Map(items.map(i=>[i.runId,i]))
  const relevantPayments=payments
    .filter(p=>itemByRun.has(p.runId))
    .sort((a,b)=>{
      if(a.paidDate!==b.paidDate) return b.paidDate.localeCompare(a.paidDate)
      return b.sequence-a.sequence
    })
  const integer='#,##0;[Red]-#,##0;0'
  const book=new ExcelJS.Workbook()

  const overview=addSheet(book,'Tổng quan công nợ',['Chỉ tiêu','Giá trị'],[
    ['Doanh nghiệp',company||'—'],
    ['Phạm vi báo cáo',scopeLabel],
    ['Ngày đối chiếu (giờ VN)',formatDate(today)],
    ['Tổng số kỳ công nợ',totals.count],
    ['Số kỳ còn phải trả',totals.openCount],
    ['Số kỳ quá hạn',totals.overdueCount],
    ['Số kỳ sắp đến hạn (≤ 7 ngày)',totals.dueSoonCount],
    ['Số kỳ thanh toán một phần',totals.partialCount],
    ['Số kỳ chưa đặt hạn',totals.noDueDateCount],
    ['Số kỳ đã tất toán',totals.settledCount],
    ['Tổng tiền phải trả (đ)',exact(totals.totalPayable)],
    ['Đã thanh toán (đ)',exact(totals.totalPaid)],
    ['Còn phải trả (đ)',exact(totals.totalRemaining)],
    ['Công nợ quá hạn (đ)',exact(totals.totalOverdue)],
    ['Sắp đến hạn ≤ 7 ngày (đ)',exact(totals.totalDueSoon)],
    ['Quy tắc tính','Chỉ tính các kỳ đã duyệt và khóa kỳ. Quá hạn khi còn số dư và hạn thanh toán nhỏ hơn ngày đối chiếu theo giờ Việt Nam.'],
    ['Thanh toán từng phần','Tổng đã trả gồm các đợt thanh toán cộng với các bút toán đảo âm. Số vượt 15 chữ số được lưu dạng văn bản để giữ chính xác.']
  ])
  overview.autoFilter=undefined
  overview.getColumn(1).width=32
  overview.getColumn(2).width=54
  for(const row of [12,13,14,15,16]) overview.getCell(row,2).numFmt=integer
  for(const row of [17,18]){
    overview.getCell(row,2).alignment={wrapText:true,vertical:'middle'}
    overview.getRow(row).height=36
  }

  const vendorSheet=addSheet(book,'Tổng hợp nhà thầu',[
    'Mã nhà thầu','Tên nhà thầu','Trạng thái','Số kỳ công nợ','Kỳ chưa tất toán','Kỳ quá hạn',
    'Tổng phải trả (đ)','Đã thanh toán (đ)','Còn phải trả (đ)','Công nợ quá hạn (đ)','Hạn gần nhất chưa trả'
  ],byVendor.map(v=>[
    v.code,v.vendor,v.vendorArchived?'Đã ngừng':'Đang hoạt động',v.periodCount,v.openCount,v.overdueCount,
    exact(v.totalAmount),exact(v.paidAmount),exact(v.remainingAmount),exact(v.overdueAmount),
    v.nearestDueDate?formatDate(v.nearestDueDate):'—'
  ]))
  if(byVendor.length){
    const totalRow=vendorSheet.addRow([
      'TỔNG CỘNG','', '',totals.count,totals.openCount,totals.overdueCount,
      exact(totals.totalPayable),exact(totals.totalPaid),exact(totals.totalRemaining),exact(totals.totalOverdue),''
    ])
    totalRow.font={bold:true}
    totalRow.eachCell(cell=>{cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFE8F5F2'}}})
  }
  vendorSheet.getColumn(2).width=32
  for(const col of [7,8,9,10]) vendorSheet.getColumn(col).numFmt=integer

  const detailSheet=addSheet(book,'Chi tiết công nợ',[
    'Mã nhà thầu','Tên nhà thầu','Kỳ đối soát','Phiên bản','Ngày duyệt','Hạn thanh toán',
    'Trạng thái trả','Tình trạng hạn','Số ngày quá hạn','Tổng phải trả (đ)','Đã thanh toán (đ)',
    'Còn phải trả (đ)','Số đợt trả còn hiệu lực','Ngày trả gần nhất','Ghi chú hạn thanh toán','Chờ duyệt đảo'
  ],views.map(v=>[
    v.item.code,v.item.vendor,monthLabel(v.item.month),'#'+v.item.version,
    new Date(v.item.approvedAt).toLocaleDateString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}),
    formatDate(v.item.dueDate),payableStatusNames[v.item.status],dueLabel(v),
    v.daysOverdue||null,exact(v.total),exact(v.paid),exact(v.remaining),
    v.item.paymentCount,formatDate(v.item.lastPaidDate),v.item.dueDateNote??'',v.item.hasPendingReversal?'Có':'Không'
  ]))
  detailSheet.getColumn(2).width=30
  detailSheet.getColumn(8).width=28
  detailSheet.getColumn(15).width=36
  for(const col of [10,11,12]) detailSheet.getColumn(col).numFmt=integer

  const historySheet=addSheet(book,'Lịch sử thanh toán',[
    'Mã nhà thầu','Tên nhà thầu','Kỳ đối soát','Phiên bản','Đợt','Ngày thanh toán',
    'Số tiền thanh toán (đ)','Mã chứng từ','Ghi chú','Người ghi nhận / Duyệt','Vai trò','Thời điểm ghi nhận',
    'Loại giao dịch','Trạng thái / Tham chiếu','Người đề xuất đảo','Lý do yêu cầu đảo','Ghi chú duyệt đảo'
  ],relevantPayments.map(p=>{
    const item=itemByRun.get(p.runId)!
    const isRev=p.kind==='Reversal'
    const statusText=isRev
      ?'Đảo đợt #'+p.reversesSequence
      :p.reversedBySequence?'Đã hủy/đảo bởi đợt #'+p.reversedBySequence:'Hiệu lực'
    const requester=isRev&&p.requestedByEmail
      ?p.requestedByEmail+(p.requestedByRole?' ('+(roleNames[p.requestedByRole]??p.requestedByRole)+')':'')
      :''
    return [
      item.code,item.vendor,monthLabel(item.month),'#'+item.version,p.sequence,formatDate(p.paidDate),
      exact(BigInt(p.amount)),p.reference,p.note??'',p.actorEmail,roleNames[p.workRole]??p.workRole,
      new Date(p.createdAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}),
      isRev?'Bút toán đảo':'Thanh toán',statusText,requester,p.reversalReason??'',p.reversalDecisionNote??''
    ]
  }))
  historySheet.getColumn(2).width=30
  historySheet.getColumn(7).numFmt=integer
  historySheet.getColumn(8).width=24
  historySheet.getColumn(9).width=36
  historySheet.getColumn(10).width=28
  historySheet.getColumn(12).width=24
  historySheet.getColumn(13).width=16
  historySheet.getColumn(14).width=28
  historySheet.getColumn(15).width=32
  for(const col of [16,17]){
    historySheet.getColumn(col).width=42
    historySheet.getColumn(col).alignment={wrapText:true,vertical:'middle'}
  }

  return book
}

export async function save(book:ExcelJS.Workbook,name:string,authorize?:()=>Promise<void>){
  const buffer=await book.xlsx.writeBuffer()
  await authorize?.()
  const url=URL.createObjectURL(new Blob([buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}))
  const link=document.createElement('a')
  link.href=url
  link.download=name
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
