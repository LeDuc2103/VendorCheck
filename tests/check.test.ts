import {actionsFor,latestRuns,settlement,type ReviewInfo} from '../frontend/approval.ts'
import {vietQR} from '../frontend/subscription.ts'
import {channel,publicLink,sources} from '../frontend/trials.ts'
import {overview} from '../frontend/overview.ts'
import type {Run} from '../frontend/api.ts'
import {costSeries,parseThreshold,type Cost} from '../frontend/costs.ts'
import {analyzePayables,canApproveReversal,classifyPayable,dueLabel,filterPayables,parsePaymentAmount,paymentReferenceError,selectedPayable,type PayableItem,type PaymentTranche} from '../frontend/payables.ts'
import {compareVersions} from '../frontend/versions.ts'
import {payableReport,versionReport} from '../frontend/excel.ts'
import ExcelJS from 'exceljs'
import {test} from 'node:test'
import assert from 'node:assert/strict'

test('nguồn đăng ký chỉ giữ tên kênh, bỏ đường dẫn và thông tin ngoài danh sách',()=>{
  for(const key of Object.keys(sources))assert.equal(channel('?utm_source='+key.toUpperCase(),''),key)
  assert.equal(channel('?utm_source=facebook','https://chodev.pro/p/sample'),'facebook')
  assert.equal(channel('','https://l.instagram.com/?tracking=private'),'instagram')
  assert.equal(channel('?utm_source=unlisted','https://chodev.pro/p/sample'),'chodev')
  for(const origin of ['https://www.google.com/','https://google.com.vn/search?q=private','https://www.google.com.vn/'])
    assert.equal(channel('',origin),'google')
  for(const notSearch of ['https://google.com.test/','https://mail.google.com/','https://evilgoogle.com.vn/','file://www.google.com/'])
    assert.equal(channel('',notSearch),'direct')
  assert.equal(publicLink('/guide.html',channel('?gclid=hidden','https://www.google.com/search?q=private')),'/guide.html?utm_source=google')
  assert.equal(publicLink('/',channel('?utm_source=chodev&tag=hidden','https://google.com/')),'/?utm_source=chodev')
  assert.equal(publicLink('/',channel('','')),'/')
  assert.equal(channel('','https://notfacebook.com/'),'direct')
  assert.equal(channel('?utm_source=constructor','invalid'),'direct')
})

test('VietQR chuyển khoản động giữ số 0 đầu, tiền, nội dung và CRC16',()=>{
  const code='VCK0123456789ABCDEF'
  assert.equal(vietQR('000000','0000000000',390000,code),
    '00020101021238540010A00000072701240006000000011000000000000208QRIBFTTA530370454063900005802VN62230819VCK0123456789ABCDEF63048E65')
  assert.throws(()=>vietQR('000000','0000000000',390000,'VCK'))
  assert.throws(()=>vietQR('000000','0000000000',1.5,code))
  assert.throws(()=>vietQR('00000','0000000000',390000,code))
})
import {summarize,filterRows,samples,entries,compare,suggest,fields} from '../frontend/check.ts'
import {read,workbook,report} from '../frontend/excel.ts'
import {checkPeriod,compactRows,encodeUploadBody,extractPeriodsFromText,inspectPayload,CLOUD_SAFE_WIRE_LIMIT,MAX_DECOMPRESSED_LIMIT} from '../frontend/preflight.ts'

const period:Run={runId:'a',vendorId:'a',code:'A',vendor:'A',month:'2026-12-01',version:1,createdAt:'2026-12-30',
  state:'Approved',payableTotal:'9007199254740993000001',payablePaid:'99',dueDate:null,
  matched:1,changed:0,missingFactory:0,missingVendor:0,duplicate:0,net:'0'}

test('tổng quan chỉ dùng phiên cuối, số dư chính xác và ngày Việt Nam qua năm mới',()=>{
  const runs:Run[]=[period,{...period,version:2,dueDate:'2026-12-29'},
    ...[null,'2026-12-30','2027-01-06','2027-01-07'].map((dueDate,i)=>({...period,runId:String(i),vendorId:String(i),dueDate})),
    {...period,vendorId:'paid',runId:'paid',state:'Paid',payablePaid:period.payableTotal}]
  const home=overview(runs,'Accountant','2026-12-30')
  assert.equal(home.latest.length,6)
  assert.equal(home.count('open'),5)
  assert.equal(home.count('undated'),1)
  assert.equal(home.count('overdue'),1)
  assert.equal(home.count('soon'),2)
  assert.equal(home.rows[0].focus,'overdue')
  assert.equal(home.outstanding,5n*(9007199254740993000001n-99n))
  assert.equal(home.rows.find(r=>r.run.runId==='1')?.reason,'Đến hạn hôm nay')
  const updated=overview([{...period,dueDate:'2027-01-01'}],'Owner','2026-12-30')
  assert.equal(updated.count('undated'),0)
  assert.equal(updated.count('soon'),1)
})

test('việc ưu tiên bỏ qua kỳ tự lập khi duyệt và giữ yêu cầu đảo trên kỳ đã trả',()=>{
  const runs:Run[]=[{...period,state:'Confirmed',preparedByMe:true},
    {...period,runId:'b',vendorId:'b',state:'Confirmed',preparedByMe:false},
    {...period,runId:'c',vendorId:'c',state:'Paid',payablePaid:period.payableTotal,hasPendingReversal:true},
    {...period,runId:'d',vendorId:'d',state:'Returned'}]
  for(const role of ['Owner','Manager'] as const){
    const home=overview(runs,role,'2026-12-30')
    assert.deepEqual(home.rows.filter(r=>r.tags.includes('approve')).map(r=>r.run.runId),['b'])
    assert.equal(home.count('reversal'),1)
    assert.equal(home.count('open'),0)
    assert.equal(home.rows[0].destination,'payable')
  }
  const staff=overview(runs,'Reconciler','2026-12-30')
  assert.equal(staff.count('priority'),1)
  assert.equal(staff.rows[0].focus,'returned')
  assert.equal(staff.count('approve'),0)
  assert.equal(overview([],'Owner','2026-12-30').count('priority'),0)
})

test('chỉ hiện thao tác đúng vai trò và phiên mới nhất, tiền nguyên chính xác',()=>{
  const previous={vendorId:'v',month:'2026-12',version:4}
  const current={...previous,version:5}
  const other={...previous,vendorId:'b'}
  assert.deepEqual(latestRuns([current,other,previous]),[current,other])
  const basis={expected:'9007199254740993',requested:'9007199254740993',warnings:[]}
  assert.deepEqual(settlement('9.007.199.254.740.993',basis),{amount:basis.expected,explain:false})
  assert.equal(settlement('9007199254740994',basis).explain,true)
  assert.equal(settlement(basis.expected,{...basis,warnings:['Lệch giá']}).explain,true)
  for(const bad of ['','0','-2','12.34','1e9','9'.repeat(23)])assert.equal(settlement(bad,basis).amount,null)
  const entry={state:'Pending' as const,step:0,actorId:'a',actorEmail:'a@example.invalid',workRole:'Owner' as const,
    amount:null,note:null,reference:null,createdAt:'2026-12-16'}
  const info:ReviewInfo={latest:true,events:[entry],basis}
  assert.ok(actionsFor(info,'Reconciler','a').confirm)
  assert.equal(actionsFor(info,'Manager','b').confirm,false)
  info.events.push({...entry,step:1,state:'Confirmed',actorId:'b',amount:basis.expected})
  assert.equal(actionsFor(info,'Manager','a').approve,false)
  assert.equal(actionsFor(info,'Owner','b').approve,false)
  assert.ok(actionsFor(info,'Manager','c').approve)
  assert.equal(actionsFor({...info,latest:false},'Owner','c').approve,false)
  info.events.push({...entry,step:2,state:'Approved',actorId:'c',amount:basis.expected})
  assert.equal(actionsFor(info,'Manager','c').pay,false)
  assert.ok(actionsFor(info,'Accountant','d').pay)
  assert.equal(actionsFor(info,'Owner','a').correct,false)
  info.events.push({...entry,step:3,state:'Paid',actorId:'d',amount:basis.expected})
  assert.equal(actionsFor(info,'Owner','a').pay,false)
})

test('nhận biết mã chứng từ trùng trong một khoản, chỉ rõ đúng đợt đã trả',()=>{
  const paid=[{reference:'PC-01',sequence:1},{reference:'Đợt-02',sequence:2}]
  assert.match(paymentReferenceError('  pc-01  ',paid)??'',/#1/)
  assert.match(paymentReferenceError('ĐỢT-02'.normalize('NFD'),paid)??'',/#2/)
  assert.equal(paymentReferenceError('PC-010',paid),null)
  assert.equal(paymentReferenceError('PC-01',[]),null)
})

test('hai mẫu Excel, phân loại, số tiền và xuất lại',async()=>{
  const lists=await Promise.all(samples.map(async s=>{
    const book=workbook('Mẫu',s.headers,s.rows.map(r=>r.cells))
    const data=await read(s.name,await book.xlsx.writeBuffer())
    return entries(data,suggest(data))
  }))
  const result=compare(lists[0],lists[1])
  assert.deepEqual(result.map(r=>r.status),[1,0,1,0,4,3,2])
  assert.deepEqual(result.map(r=>r.delta),[150000,0,-180000,0,null,null,null])
  const out=report(result,samples.map(s=>s.name))
  const exported=await read('result.xlsx',await out.xlsx.writeBuffer())
  assert.equal(exported.rows.length,7)
  assert.equal(exported.rows[4].cells[4],'6, 7')
  assert.equal(exported.rows[2].cells[11],-180000)
})
test('kiểm tra mã, giờ, mapping và công thức',()=>{
  const parse=(cells:unknown[],map=[0,1,2,-1])=>entries({name:'a',headers:fields,rows:[{row:2,cells}]},map)
  assert.throws(()=>parse([' ',0,0]))
  assert.throws(()=>parse(['a',-1,0]))
  assert.throws(()=>parse(['a',1,0],[0,1,1,-1]))
  assert.throws(()=>parse(['a',{formula:'1+1'},0]))
  const a=parse(['001','1,25',0])
  assert.equal(a[0].hours,1.25)
  assert.equal(compare(a,a)[0].delta,null)
  assert.equal(compare(a,parse([1,1.25,0])).length,2)
  assert.equal(compare([...a,...a],a)[0].status,4)
})

test('không bù trừ ẩn, lọc và truy ngược mã trùng',()=>{
  const [a,b]=samples.map(s=>entries(s,suggest(s)))
  const rows=compare(a,b)
  assert.deepEqual(summarize(rows),{counts:[2,2,1,1,1],paired:4,higher:150000n,lower:180000n,net:-30000n})
  assert.equal(filterRows(rows,-2,'').length,5)
  const subset=filterRows(rows,4,' nv005 ')
  const book=report(subset,['a','b'],'ABC','2026-12')
  assert.equal(book.worksheets[0].rowCount,2)
  assert.equal(book.worksheets[1].getCell('B3').value,'ABC')
  assert.equal(book.worksheets[1].getCell('B9').value,'—')
  assert.equal(book.worksheets[2].rowCount,4)
  assert.equal(book.worksheets[2].getCell('C4').value,7)
})
test('không tự ghép cột mơ hồ hoặc OT theo từng hệ số',()=>{
  assert.deepEqual(suggest({...samples[0],headers:['MSNV','Mã NV','Giờ thường','OT150','OT200','Amount']}),[-1,2,-1,5])
})

const run={vendorId:'v1',vendor:'Công ty mẫu',code:'V01',month:'2026-12-01'}
const pair={before:{...run,version:1,runId:'a'},after:{...run,version:3,runId:'b'}}
const row=(workerCode,source,amount,rowNumber=2,hours=8,ot=0)=>({workerCode,source,amount,rowNumber,hours,ot})

test('so phiên tách nguồn, phân biệt thêm bớt và giữ đúng số lẻ',()=>{
  const before=[row('001','factory',100,2,7.1),row('001','vendor',130),
    row('A','factory',80,3),row('A','vendor',80,3),row('a','vendor',10,4)]
  const after=[row('001','factory',120,6,7.2),row('001','vendor',130,5,8,1),
    row('A','factory',80,4),row('A','vendor',80,8),row('1','factory',50,7)]
  const diff=compareVersions(pair,{before,after})
  assert.equal(diff.unchanged,1)
  assert.deepEqual(diff.kinds,[1,1,1])
  assert.deepEqual(diff.counts,[2,2])
  assert.equal(diff.net,-20n)
  assert.equal(diff.changes[0].net,-20)
  assert.equal(diff.changes[0].sides[0].hours,0.1)
  assert.equal(diff.changes[0].sides[1].ot,1)
  assert.deepEqual(diff.changes.map(x=>x.id),['001','a','1'])
  for(const invalid of [{month:'2026-11-01'},{vendorId:'v2'},{version:1},{runId:'a'}])
    assert.throws(()=>compareVersions({...pair,after:{...pair.after,...invalid}},{before,after}))
})

test('trùng mã chỉ so tập dòng, bỏ qua vị trí và giữ các dòng khi xuất',async()=>{
  const before=[row('D','factory',90),row('D','vendor',100),row('D','vendor',200,3)]
  const reordered=[before[0],{...before[2],rowNumber:8},{...before[1],rowNumber:9}]
  assert.equal(compareVersions(pair,{before,after:reordered}).changes.length,0)
  const diff=compareVersions(pair,{before,after:[...reordered,row('D','vendor',100,10)]})
  assert.equal(diff.changes.length,1)
  assert.equal(diff.changes[0].sides[0],null)
  assert.equal(diff.changes[0].sides[1].amount,null)
  assert.equal(diff.net,null)
  const book=versionReport(diff)
  assert.equal(book.getWorksheet('Dòng nguồn').rowCount,8)
  assert.equal(book.getWorksheet('Bảng công').rowCount,1)
  assert.equal(book.getWorksheet('Bảng kê').getCell('M2').value,3)
  const fixed=compareVersions(pair,{before,after:before.slice(0,2)})
  assert.equal(fixed.entered,1)
  assert.equal(fixed.net,null)
  assert.equal(fixed.changes[0].net,null)
  const noChange=versionReport(compareVersions(pair,{before,after:reordered}))
  assert.equal(noChange.getWorksheet('Chênh lệch').rowCount,1)
  await noChange.xlsx.writeBuffer()
})

test('Excel so sánh có tổng, hai nguồn riêng và chỉ giữ mã thay đổi',async()=>{
  const before=[row('001','factory',100),row('001','vendor',130),row('A','vendor',50,5)]
  const after=[row('001','factory',100),row('001','vendor',110,3,8,1),row('A','vendor',50,4)]
  const book=versionReport(compareVersions(pair,{before,after}))
  const opened=new ExcelJS.Workbook()
  await opened.xlsx.load(await book.xlsx.writeBuffer())
  assert.deepEqual(opened.worksheets.map(s=>s.name),['Tổng quan','Chênh lệch','Bảng công','Bảng kê','Dòng nguồn'])
  const total=opened.getWorksheet('Tổng quan')
  assert.equal(total.getCell('B1').value,'#1')
  assert.equal(total.getCell('C1').value,'#3')
  assert.equal(total.getCell('D4').value,-20)
  assert.equal(opened.getWorksheet('Chênh lệch').getCell('A2').value,'001')
  assert.equal(opened.getWorksheet('Chênh lệch').rowCount,2)
  assert.equal(opened.getWorksheet('Bảng công').rowCount,1)
  assert.equal(opened.getWorksheet('Bảng kê').getCell('K2').value,-20)
  assert.equal(opened.getWorksheet('Dòng nguồn').rowCount,5)
})

test('thiếu tiền không thay bằng 0, thay đổi tập ghép được giải thích riêng',()=>{
  const both=[row('1','factory',50),row('1','vendor',40)]
  const before=[...both,row('2','factory',50,3),row('2','vendor',90,3)]
  const after=[...both,row('2','vendor',90,3),row('3','factory',90,4),row('3','vendor',90,4)]
  const diff=compareVersions(pair,{before,after})
  assert.deepEqual([diff.entered,diff.exited,diff.net],[1,1,-40n])
  assert.deepEqual(diff.changes.map(r=>r.net),[null,null])
  const hours=compareVersions(pair,{before,after:before.map(r=>({...r,amount:null}))})
  assert.equal(hours.net,null)
  assert.equal(hours.changes[0].sides[1].amount,null)
  assert.equal(versionReport(hours).getWorksheet('Tổng quan').getCell('D4').value,null)
})

test('tổng thay đổi vượt chính xác số JavaScript dùng số nguyên lớn',()=>{
  const version=(a,b)=>Array.from({length:10000},(_,i)=>[row(String(i),'factory',a,i+2),row(String(i),'vendor',b,i+2)]).flat()
  const diff=compareVersions(pair,{before:version(999999999999,0),after:version(0,999999999999)})
  assert.equal(diff.net,19999999999980000n)
  assert.equal(diff.changes.length,10000)
})

test('chi phí xếp theo phần kê cao, vượt ngưỡng nghiêm ngặt, giữ nguyên số tiền lớn',()=>{
  const base:Cost={month:'2026-01-01',vendorId:'v1',runId:'a',code:'A',vendor:'Test',version:1,
    paired:2,factory:'9007199254740993',invoiced:'9007199254740994',higher:'100',lower:'99'}
  const rows=[{...base,vendorId:'v2',runId:'b',code:'B',higher:'90',lower:'0',factory:'0',invoiced:'90'},base,
    {...base,vendorId:'v3',runId:'c',code:'C',higher:null,lower:null,paired:0,factory:null,invoiced:null}]
  const series=costSeries(rows,base.month,3,'',90n)
  assert.deepEqual(series.map(s=>s.date),['2025-11-01','2025-12-01','2026-01-01'])
  assert.equal(series[0].totals,null)
  const month=series[2]
  assert.deepEqual(month.totals,{factory:9007199254740993n,invoiced:9007199254741084n,higher:190n,net:91n})
  assert.equal(month.paired,4)
  assert.equal(month.alerts,1)
  assert.deepEqual(month.ranked.map(r=>[r.run.code,r.alert]),[['A',true],['B',false],['C',false]])
  assert.equal(costSeries(rows,base.month,1,'v2',90n)[0].alerts,0)
  assert.equal(costSeries(rows,base.month,1,'v2',89n)[0].totals?.higher,90n)
  assert.equal(costSeries(rows,base.month,1,'v3',0n)[0].totals,null)
  assert.equal(costSeries([{...base,higher:'0',lower:'0',factory:'0',invoiced:'0'}],base.month,1,'',0n)[0].totals?.net,0n)
  assert.equal(costSeries(rows,base.month,1,'',null)[0].alerts,0)
})
test('ngưỡng tính bằng đồng, cho phép phân nhóm hàng nghìn và từ chối số sai',()=>{
  assert.equal(parseThreshold('0'),0n)
  assert.equal(parseThreshold(' 2.500.000 '),2500000n)
  assert.equal(parseThreshold('9007199254740993'),9007199254740993n)
  for(const bad of ['',' ','-1','2.5','1.00.000','abc','1e8','1,5'])assert.equal(parseThreshold(bad),null)
})

test('nhận cột hợp đồng, giữ giờ đêm là phần của tổng giờ và xuất đúng phạm vi',async()=>{
  const {templateHeaders,reviewedRows,effective}=await import('../frontend/pricing.ts')
  const sheet=(supplier:boolean,cells:unknown[])=>({name:'test',headers:templateHeaders(supplier),rows:[{row:2,cells}]})
  const factory=sheet(false,['01',8,0,260000,0,2])
  const vendor=sheet(true,['01',8,0,270000,0,2,30000,45000,90000,15000])
  const a=entries(factory,suggest(factory,'factory')),b=entries(vendor,suggest(vendor,'vendor'))
  assert.equal(b[0].nightRate,15000)
  assert.equal(a[0].night,2)
  assert.equal(compare(a,[{...a[0],night:1}])[0].status,1)
  const bad=sheet(false,['x',8,0,0,0,8.01])
  assert.throws(()=>entries(bad,suggest(bad,'factory')),/Giờ đêm/)
  const formula=sheet(true,['x',8,0,1,0,0,{formula:'1+1'}])
  assert.throws(()=>entries(formula,suggest(formula,'vendor')))
  const contract={code:'A',contractId:'test',vendorId:'a',regularRate:30000,otRate:45000,holidayRate:90000,nightRate:10000,
    startMonth:'2026-01-01',endMonth:'2026-12-01',isArchived:false}
  assert.equal(effective([contract],'a','2026-12'),contract)
  assert.equal(effective([contract],'a','2027-01'),undefined)
  assert.equal(effective([contract],'b','2026-01'),undefined)
  assert.equal(effective([{...contract,isArchived:true}],'a','2026-01'),undefined)
  const line={id:'01',expected:'260000',delta:'10000',wrongRates:['Phụ cấp đêm'],missingRates:[]}
  const review={contract,lines:[line,{...line,id:'02'}],expected:'520000',requested:'540000',higher:'20000',lower:'0'}
  const data=compare(a,b)
  assert.equal(reviewedRows(data,review)[0].flags.length,2)
  const hoursOnly=compare(a,[{...b[0],hours:7}])
  assert.ok(reviewedRows(hoursOnly,review)[0].flags.includes('Giờ kê khác bảng công'))
  const book=report(data,['a','b'],'nhà thầu','2026-01',review)
  const restored=new ExcelJS.Workbook()
  await restored.xlsx.load(await book.xlsx.writeBuffer())
  const result=restored.getWorksheet('Kiểm tra hợp đồng')!
  assert.equal(result.rowCount,2)
  assert.equal(result.getCell('F2').value,260000)
  assert.equal(result.getCell('H2').value,10000)
  assert.match(String(result.getCell('I2').value),/Phụ cấp đêm/)
  assert.equal(result.getCell('M2').value,15000)
  assert.equal(result.getCell('Q2').value,10000)
  assert.equal(restored.getWorksheet('Nguồn')!.getCell('B15').value,260000)
})

test('so phiên phát hiện riêng thay đổi ca đêm, phụ cấp và giờ lễ',()=>{
  const original={...row('A','vendor',250000),night:1,nightRate:10000,holiday:0}
  const revised={...original,night:2,nightRate:5000,holiday:1}
  const diff=compareVersions(pair,{before:[original],after:[revised]})
  assert.equal(diff.changes.length,1)
  const label=diff.changes[0].sides[1]!.label
  assert.match(label,/Giờ ca đêm/)
  assert.match(label,/Giờ ngày lễ/)
  assert.match(label,/Phụ cấp đêm/)
  const lines=versionReport(diff).getWorksheet('Dòng nguồn')!
  assert.equal(lines.getCell('M3').value,5000)
})

test('công nợ tính đúng quá hạn, thanh toán từng phần, số nguyên lớn và báo cáo Excel 4 trang',async()=>{
  const today='2026-12-17'
  const basePayable:PayableItem={
    runId:'r1',vendorId:'v1',vendor:'Công ty A',code:'V01',vendorArchived:false,
    month:'2026-11-01',version:2,totalAmount:'9007199254740993',paidAmount:'4000000000000000',
    remainingAmount:'5007199254740993',paymentCount:1,dueDate:'2026-12-10',
    dueDateNote:'Thanh toán 2 đợt',dueDateByEmail:'kt@example.invalid',dueDateUpdatedAt:'2026-12-01T00:00:00Z',
    approvedAt:'2026-12-01T02:00:00Z',paidAt:null,lastPaidDate:'2026-12-05',status:'Partial'
  }
  const dueToday:PayableItem={
    ...basePayable,runId:'r2',month:'2026-12-01',version:1,totalAmount:'500000',paidAmount:'0',
    remainingAmount:'500000',paymentCount:0,dueDate:'2026-12-17',lastPaidDate:null,status:'Unpaid'
  }
  const noDue:PayableItem={
    ...basePayable,runId:'r3',vendorId:'v2',vendor:'Công ty B',code:'V02',month:'2026-12-01',
    totalAmount:'300000',paidAmount:'0',remainingAmount:'300000',paymentCount:0,dueDate:null,lastPaidDate:null,status:'Unpaid'
  }
  const settledLate:PayableItem={
    ...basePayable,runId:'r4',vendorId:'v2',vendor:'Công ty B',code:'V02',month:'2026-10-01',
    totalAmount:'200000',paidAmount:'200000',remainingAmount:'0',paymentCount:1,dueDate:'2026-11-15',
    paidAt:'2026-11-20T05:00:00Z',lastPaidDate:'2026-11-20',status:'Paid'
  }

  const overdueView=classifyPayable(basePayable,today)
  assert.equal(overdueView.dueState,'overdue')
  assert.equal(overdueView.daysOverdue,7)
  assert.equal(dueLabel(overdueView),'Quá hạn 7 ngày')
  const todayView=classifyPayable(dueToday,today)
  assert.equal(todayView.dueState,'dueSoon')
  assert.equal(todayView.daysOverdue,0)
  assert.equal(dueLabel(todayView),'Đến hạn hôm nay')
  const paidView=classifyPayable(settledLate,today)
  assert.equal(paidView.dueState,'settled')
  assert.equal(paidView.paidLateDays,5)
  assert.match(dueLabel(paidView),/trễ 5 ngày/)

  const analysis=analyzePayables([settledLate,noDue,dueToday,basePayable],today)
  assert.deepEqual(analysis.views.map(v=>v.item.runId),['r1','r2','r3','r4'])
  assert.equal(analysis.totals.totalPayable,9007199255740993n)
  assert.equal(analysis.totals.totalPaid,4000000000200000n)
  assert.equal(analysis.totals.totalRemaining,5007199255540993n)
  assert.equal(analysis.totals.totalOverdue,5007199254740993n)
  assert.equal(analysis.totals.overdueCount,1)
  assert.equal(analysis.totals.dueSoonCount,1)
  assert.equal(analysis.totals.noDueDateCount,1)
  assert.equal(analysis.totals.settledCount,1)
  assert.equal(analysis.byVendor[0].code,'V01')
  assert.equal(analysis.byVendor[0].nearestDueDate,'2026-12-10')
  assert.equal(analysis.byVendor[1].nearestDueDate,null)

  assert.deepEqual(filterPayables(analysis.views,'overdue','','').map(v=>v.item.runId),['r1'])
  assert.deepEqual(filterPayables(analysis.views,'partial','','').map(v=>v.item.runId),['r1'])
  assert.deepEqual(filterPayables(analysis.views,'open','v2','').map(v=>v.item.runId),['r3'])
  assert.deepEqual(filterPayables(analysis.views,'paid','','10/2026').map(v=>v.item.runId),['r4'])
  const vendorB=filterPayables(analysis.views,'open','v2','')
  assert.equal(selectedPayable(vendorB,'r1'),undefined)
  assert.equal(selectedPayable(vendorB,'r3')?.item.runId,'r3')
  assert.equal(selectedPayable(vendorB,'')?.item.runId,'r3')
  assert.equal(selectedPayable(filterPayables(analysis.views,'paid','',''),'r1'),undefined)
  assert.equal(selectedPayable(filterPayables(analysis.views,'all','','V02'),'r1'),undefined)
  assert.equal(selectedPayable([],'r1'),undefined)

  assert.deepEqual(parsePaymentAmount('500.000',1000000n),{amount:'500000',error:null})
  assert.equal(parsePaymentAmount('1.000.001',1000000n).amount,null)
  assert.equal(parsePaymentAmount('0',1000000n).amount,null)
  assert.equal(parsePaymentAmount('-5',1000000n).amount,null)

  const payments:PaymentTranche[]=[
    {runId:'r1',sequence:1,amount:'4000000000000000',paidDate:'2026-12-05',reference:'UNC-01',note:'Đợt 1',
      actorId:'u1',actorEmail:'kt@example.invalid',workRole:'Accountant',createdAt:'2026-12-05T03:00:00Z'},
    {runId:'r4',sequence:1,amount:'200000',paidDate:'2026-11-20',reference:'PC-99',note:null,
      actorId:'u1',actorEmail:'kt@example.invalid',workRole:'Owner',createdAt:'2026-11-20T05:00:00Z'},
    {runId:'other-run',sequence:1,amount:'999',paidDate:'2026-12-01',reference:'IGNORE',note:null,
      actorId:'u1',actorEmail:'kt@example.invalid',workRole:'Owner',createdAt:'2026-12-01T00:00:00Z'}
  ]
  const book=payableReport([basePayable,dueToday,noDue,settledLate],payments,today,'Công ty thử','Tất cả kỳ công nợ')
  const opened=new ExcelJS.Workbook()
  await opened.xlsx.load(await book.xlsx.writeBuffer())
  assert.deepEqual(opened.worksheets.map(s=>s.name),['Tổng quan công nợ','Tổng hợp nhà thầu','Chi tiết công nợ','Lịch sử thanh toán'])
  const overview=opened.getWorksheet('Tổng quan công nợ')!
  assert.equal(overview.getCell('B12').value,'9007199255740993')
  assert.equal(overview.getCell('B15').value,'5007199254740993')
  assert.equal(opened.getWorksheet('Tổng hợp nhà thầu')!.rowCount,4)
  assert.equal(opened.getWorksheet('Chi tiết công nợ')!.getCell('I2').value,7)
  const hist=opened.getWorksheet('Lịch sử thanh toán')!
  assert.equal(hist.rowCount,3)
  assert.equal(hist.getCell('H2').value,'UNC-01')
})

test('cảnh báo sai kỳ đối soát từ tên tệp, tên sheet, cột kỳ và kiểm tra ngày hiện tại',async()=>{
  assert.deepEqual(extractPeriodsFromText('Bang-cong-T11-2026.xlsx'),['2026-11'])
  assert.deepEqual(extractPeriodsFromText('BangKe_Tháng 9/2026.xlsx'),['2026-09'])
  assert.deepEqual(extractPeriodsFromText('BC_202611.xlsx'),['2026-11'])
  assert.deepEqual(extractPeriodsFromText('Bang-ke-11_2026.xlsx'),['2026-11'])
  // Full export dates (DD-MM-YYYY or YYYY-MM-DD) must not trigger false period guesses.
  assert.deepEqual(extractPeriodsFromText('Export_05-12-2026.xlsx'),[])
  assert.deepEqual(extractPeriodsFromText('Report_2026-12-17.xlsx'),[])

  // Real Excel workbook with worksheet title & period column
  const wb=new ExcelJS.Workbook()
  const ws=wb.addWorksheet('T11-2026')
  ws.addRow(['Mã nhân viên','Giờ thường','Giờ tăng ca','Thành tiền (đ)','Kỳ đối soát'])
  ws.addRow(['NV01',160,8,7000000,'11/2026'])
  const parsed=await read('Bang-cong.xlsx',await wb.xlsx.writeBuffer() as ArrayBuffer)
  assert.equal(parsed.sheetTitle,'T11-2026')
  assert.deepEqual(parsed.periodHints,['2026-11'])

  const sameOther=checkPeriod({
    period:'2026-12',todayMonth:'2026-12',
    files:[parsed,{name:'Bang-ke-11-2026.xlsx',headers:fields,rows:[]}]
  })
  assert.equal(sameOther.suggestedPeriod,'2026-11')
  assert.ok(sameOther.warnings.some(w=>w.code==='file_period_mismatch'&&w.confirm))

  const conflict=checkPeriod({
    period:'2026-12',todayMonth:'2026-12',
    files:[{name:'Bang-cong-T11-2026.xlsx',headers:fields,rows:[]},{name:'Bang-ke-T12-2026.xlsx',headers:fields,rows:[]}]
  })
  assert.ok(conflict.warnings.some(w=>w.code==='files_period_conflict'&&w.confirm))
  assert.equal(conflict.suggestedPeriod,null)

  const futureAndContract=checkPeriod({
    period:'2027-01',todayMonth:'2026-12',vendorId:'v1',
    files:[{name:'Bang-cong.xlsx',headers:fields,rows:[]},null],
    contracts:[{contractId:'c1',vendorId:'v1',code:'HD-2026',startMonth:'2026-01-01',endMonth:'2026-12-01',
      regularRate:30000,otRate:45000,holidayRate:90000,nightRate:10000,isArchived:false}]
  })
  assert.ok(futureAndContract.warnings.some(w=>w.code==='future_period'&&w.confirm))
  assert.ok(futureAndContract.warnings.some(w=>w.code==='outside_contract_range'&&!w.confirm))

  const oldRun=checkPeriod({
    period:'2024-11',todayMonth:'2026-12',
    files:[null,null],
    existingRun:{runId:'r1',vendorId:'v1',vendor:'A',code:'V1',month:'2024-11-01',version:1,state:'Returned',
      createdAt:'2026-12-01T00:00:00Z',matched:1,changed:0,duplicate:0,missingFactory:0,missingVendor:0,net:'0'}
  })
  assert.ok(oldRun.warnings.some(w=>w.code==='old_period'&&w.confirm))
  assert.ok(oldRun.warnings.some(w=>w.code==='existing_open_run'&&!w.confirm))

  const clean=checkPeriod({
    period:'2026-12',todayMonth:'2026-12',
    files:[{name:'Bang-cong-T12-2026.xlsx',headers:fields,rows:[]},{name:'Bang-ke-2026-12.xlsx',headers:fields,rows:[]}]
  })
  assert.deepEqual(clean.warnings,[])
})

test('nén gzip dữ liệu 10.000 dòng mã dài dưới ngưỡng 4,5 MB cloud và chặn vượt 10 MB',async()=>{
  const pad='X'.repeat(118)
  const factoryZero=Array.from({length:1},()=>({id:'NV1',hours:8,ot:0,holiday:0,night:0,amount:100000,row:2}))
  const compact=compactRows(factoryZero)
  assert.equal('holiday' in compact[0],false)
  assert.equal('night' in compact[0],false)
  assert.equal(compact[0].amount,100000)

  const factory=Array.from({length:10000},(_,i)=>({
    id:`NV${String(i).padStart(6,'0')}${pad}`,hours:176,ot:12,holiday:8,night:4,amount:8200000,row:i+2
  }))
  const vendor=factory.map(r=>({...r,regularRate:30000,otRate:45000,holidayRate:90000,nightRate:10000}))

  const status=inspectPayload(factory,vendor)
  assert.ok(status.rawBytes>=CLOUD_SAFE_WIRE_LIMIT, `Expected rawBytes >= 4.4MB, got ${status.rawBytes}`)
  assert.equal(status.level,'large')

  const encoded=await encodeUploadBody({factory:compactRows(factory),vendor:compactRows(vendor)},true)
  assert.equal(encoded.compressed,true)
  assert.ok(encoded.wireBytes<500_000,`Expected gzipped wireBytes < 500KB, got ${encoded.wireBytes}`)

  // Oversized payload > 10 MB raw must be blocked before fetch
  const hugeId='Z'.repeat(600)
  const huge=Array.from({length:10000},(_,i)=>({id:`${i}-${hugeId}`,hours:8,ot:0,amount:100000,row:i+2}))
  const blockedStatus=inspectPayload(huge,huge)
  assert.ok(blockedStatus.rawBytes>MAX_DECOMPRESSED_LIMIT)
  assert.equal(blockedStatus.level,'blocked')
  await assert.rejects(()=>encodeUploadBody({factory:compactRows(huge),vendor:compactRows(huge)},true),/vượt giới hạn tối đa/)
})

test('bút toán đảo thanh toán: tách quyền duyệt, tái sử dụng chứng từ sau đảo và tổng cột Excel khớp số dư',async()=>{
  const rev={status:'Pending' as const,requestedById:'u-req',originalActorId:'u-rec'}
  assert.equal(canApproveReversal(rev,'Accountant','u-other'),false)
  assert.equal(canApproveReversal(rev,'Reconciler','u-other'),false)
  assert.equal(canApproveReversal(rev,'Owner','u-req'),false)
  assert.equal(canApproveReversal(rev,'Manager','u-rec'),false)
  assert.equal(canApproveReversal(rev,'Manager','u-mgr'),true)
  assert.equal(canApproveReversal(rev,'Owner','u-own'),true)
  assert.equal(canApproveReversal({...rev,status:'Approved'},'Owner','u-own'),false)

  const payments:PaymentTranche[]=[
    {runId:'r1',sequence:1,kind:'Payment',reversedBySequence:3,amount:'250000',paidDate:'2026-12-10',reference:'UNC-001',
      note:'Ghi nham',actorId:'u-acc',actorEmail:'acc@example.invalid',workRole:'Accountant',createdAt:'2026-12-10T01:00:00Z'},
    {runId:'r1',sequence:2,kind:'Payment',reversedBySequence:null,amount:'320000',paidDate:'2026-12-11',reference:'UNC-002',
      note:null,actorId:'u-acc',actorEmail:'acc@example.invalid',workRole:'Accountant',createdAt:'2026-12-11T01:00:00Z'},
    {runId:'r1',sequence:3,kind:'Reversal',reversesSequence:1,amount:'-250000',paidDate:'2026-12-12',reference:'UNC-001',
      note:'Đảo đợt #1: Ghi nhầm 250k',actorId:'u-mgr',actorEmail:'mgr@example.invalid',workRole:'Manager',createdAt:'2026-12-12T01:00:00Z',
      requestedByEmail:'acc@example.invalid',requestedByRole:'Accountant',
      reversalReason:'Ghi nhầm 250k'.padEnd(300,'x'),reversalDecisionNote:'Đã đối chiếu'.padEnd(300,'y')},
    {runId:'r1',sequence:4,kind:'Payment',reversedBySequence:null,amount:'200000',paidDate:'2026-12-12',reference:'UNC-001',
      note:'Ghi lại đúng',actorId:'u-acc',actorEmail:'acc@example.invalid',workRole:'Accountant',createdAt:'2026-12-12T02:00:00Z'}
  ]
  // UNC-001 on reversed tranche #1 does not conflict; active tranche #4 does; UNC-002 active conflicts.
  assert.equal(paymentReferenceError('UNC-001',payments.slice(0,3)),null)
  assert.match(paymentReferenceError('unc-001',payments)??'',/đợt #4/)
  assert.match(paymentReferenceError('UNC-002',payments)??'',/đợt #2/)

  const item:PayableItem={
    runId:'r1',vendorId:'v1',vendor:'Nhà thầu Alpha',code:'V-ALPHA',vendorArchived:false,
    month:'2026-12-01',version:1,totalAmount:'570000',paidAmount:'520000',remainingAmount:'50000',
    paymentCount:2,ledgerCount:4,reversalCount:1,hasPendingReversal:true,
    dueDate:'2026-12-30',approvedAt:'2026-12-05T00:00:00Z',paidAt:null,lastPaidDate:'2026-12-12',status:'Partial'
  }
  const analysis=analyzePayables([item],'2026-12-17')
  assert.equal(analysis.totals.pendingReversalCount,1)
  assert.equal(filterPayables(analysis.views,'pendingReversal','','').length,1)

  const book=payableReport([item],payments,'2026-12-17','Công ty thử')
  const opened=new ExcelJS.Workbook()
  await opened.xlsx.load(await book.xlsx.writeBuffer())
  const hist=opened.getWorksheet('Lịch sử thanh toán')!
  assert.equal(hist.rowCount,5)
  let sum=0
  for(let r=2;r<=5;r++) sum+=Number(hist.getCell(r,7).value)
  assert.equal(sum,520000)
  const kinds=Array.from({length:4},(_,i)=>String(hist.getCell(i+2,13).value))
  assert.ok(kinds.includes('Bút toán đảo'))
  const refs=Array.from({length:4},(_,i)=>String(hist.getCell(i+2,14).value))
  assert.ok(refs.some(s=>s.includes('Đảo đợt #1')))
  assert.ok(refs.some(s=>s.includes('Đã hủy/đảo bởi đợt #3')))
  const revRow=hist.getRow(kinds.indexOf('Bút toán đảo')+2)
  assert.equal(revRow.getCell(10).value,'mgr@example.invalid')
  assert.equal(revRow.getCell(15).value,'acc@example.invalid (Kế toán)')
  assert.equal(revRow.getCell(16).value,payments[2].reversalReason)
  assert.equal(revRow.getCell(17).value,payments[2].reversalDecisionNote)
  assert.equal(opened.getWorksheet('Chi tiết công nợ')!.getCell('P2').value,'Có')
})
