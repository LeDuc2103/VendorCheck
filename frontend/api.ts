import type {ApprovalEntry,ApprovalState} from './approval.ts'
import type {PayableItem,PaymentTranche} from './payables.ts'
import {compare, type Entry,type HoursAndRates} from './check.ts'
import {encodeUploadBody} from './preflight.ts'

export type OtpMethod={channel:'email'|'sms',destination:string}
export type OtpSent=OtpMethod & {challengeId:string,retryAfter:number}
export type Vendor={vendorId:string, name:string, code:string, isArchived:boolean}
export type Rates={regularRate:number,otRate:number,holidayRate:number,nightRate:number}
export type Contract=Rates & {contractId:string,vendorId:string,code:string,startMonth:string,endMonth:string,isArchived:boolean}
export type ContractLine={id:string,expected:string,delta:string|null,wrongRates:string[],missingRates:string[]}
export type Review={contract:Contract,expected:string|null,requested:string|null,higher:string|null,lower:string|null,lines:ContractLine[]}
export type RunDetail={rows:SavedRow[],review:Review|null,events:ApprovalEntry[],payable?:PayableItem|null,payments?:PaymentTranche[]}
export type Run={state:ApprovalState,contractId?:string|null,runId:string, createdAt:string, vendorId:string, vendor:string, code:string, month:string, version:number,
  matched:number, changed:number, duplicate:number, missingFactory:number, missingVendor:number, net:string|null,
  payableTotal?:string|null, payablePaid?:string|null, dueDate?:string|null,preparedByMe?:boolean,hasPendingReversal?:boolean}
export type Catalog={vendors:Vendor[],runs:Run[],contracts?:Contract[],today?:string}
export type SavedRow=HoursAndRates & {workerCode:string,source:string,rowNumber:number,hours:number,ot:number,amount:number|null}

export function fromHistory(rows:SavedRow[]){
  function side(source:string):Entry[]{
    return rows.filter(r=>r.source===source).map(r=>({id:r.workerCode,hours:r.hours,ot:r.ot,amount:r.amount,row:r.rowNumber,
      holiday:r.holiday,night:r.night,regularRate:r.regularRate,otRate:r.otRate,holidayRate:r.holidayRate,nightRate:r.nightRate}))
  }
  return compare(side('factory'),side('vendor'))
}

export async function request<T>(path:string,data?:object,options?:{compress?:boolean,signal?:AbortSignal}):Promise<T>{
  const headers:Record<string,string>={'Content-Type':'application/json','X-VendorCheck':'1'}
  let body:BodyInit|undefined
  if(data!==undefined){
    if(options?.compress){
      const encoded=await encodeUploadBody(data,true)
      body=encoded.body as BodyInit
      if(encoded.compressed) headers['Content-Encoding']='gzip'
    }else{
      body=JSON.stringify(data)
    }
  }
  const savingRun=!!data&&path.startsWith('reconciliations?')
  function interrupted(error:unknown):never{
    if(savingRun)throw Error('Chưa nhận được kết quả lưu. Hãy kiểm tra Lịch sử trước khi thử lại để tránh tạo trùng phiên.')
    throw error
  }
  const result=await fetch('/api/v1/'+path,{method:data?'POST':'GET',credentials:'same-origin',cache:'no-store',
    headers,body,signal:options?.signal??AbortSignal.timeout(60000)}).catch(interrupted)
  if(!result.ok){
    if(path==='trial-requests'&&result.status!==429)
      throw Error(result.status===400?'Kiểm tra lại tên, email và số điện thoại.':'Chưa gửi được yêu cầu. Vui lòng thử lại hoặc liên hệ qua email.')
    if(path.startsWith('admin/trial-requests/')&&result.status===409)
      throw Error('Yêu cầu đã thay đổi, hoặc doanh nghiệp hay email đã tồn tại. Hãy tải lại và kiểm tra trước khi cấp Trial.')
    if(result.status===401) window.dispatchEvent(new Event('focus'))
    const errors:Record<number,string>={400:'Vui lòng kiểm tra lại dữ liệu đã nhập.',401:'Phiên đã kết thúc. Hãy đăng nhập lại.',
      403:'Bạn không có quyền thực hiện thao tác này.',404:'Không tìm thấy dữ liệu hoặc nhà thầu đã ngừng hoạt động.',
      413:'Dữ liệu gửi lên vượt giới hạn dung lượng của máy chủ (tối đa 4,5 MB trên cloud). Hãy rút gọn mã nhân viên, bỏ cột tùy chọn không dùng hoặc tách nhỏ tệp.',
      422:'Gói đã đạt giới hạn. Hãy ngừng một mục đang hoạt động hoặc nâng gói.',
      429:'Bạn đã thao tác quá nhiều lần. Hãy thử lại sau '+(Number(result.headers.get('Retry-After'))||60)+' giây.',
      502:'Chưa gửi được OTP. Kiểm tra dịch vụ gửi rồi thử lại.',
      503:'Chưa cấu hình kênh gửi OTP. Hãy chạy otp.bat trên máy chủ.',
      409:'Email hoặc mã đã tồn tại, hoặc dữ liệu vừa thay đổi. Hãy tải lại để kiểm tra.'}
    if(path.startsWith('subscriptions')||path.startsWith('admin/subscriptions')){
      if(result.status===503)throw Error('Chưa mở thanh toán SePay. Vui lòng liên hệ quản trị viên.')
      if(result.status===409){
        const conflict=await result.json().catch(()=>null)
        if(conflict?.code==='order_review')throw Error('Vui lòng liên hệ quản trị viên để đối chiếu đơn trước.')
        if(conflict?.code==='order_pending')throw Error('Doanh nghiệp đang có đơn chờ thanh toán. Hãy kiểm tra đơn hiện tại.')
        if(conflict?.code==='plan_change')throw Error('Doanh nghiệp chưa thể tự chuyển sang gói này. Vui lòng liên hệ quản trị viên.')
        throw Error('Giá hoặc trạng thái vừa thay đổi. Tải lại để kiểm tra trước khi tiếp tục.')
      }
    }
    const approval=path.endsWith('/approval')
    if(path==='payables/reminders'&&result.status===503)
      throw Error('Chưa thể cập nhật nhắc hạn. Hãy tải lại và kiểm tra cấu hình email hoặc lịch gửi.')
    const payable=path.includes('/payables') || path.startsWith('payables')
    if((approval||payable)&&result.status===409){
      const conflict=await result.json().catch(()=>null)
      if(conflict?.code==='already_paid') throw Error('Kỳ công nợ này đã thanh toán đủ.')
      if(conflict?.code==='stale_sequence') throw Error('Số dư vừa thay đổi. Bấm Tải lại, kiểm tra các đợt đã trả và xác nhận lại số tiền.')
      if(conflict?.code==='duplicate_reference') throw Error('Mã chứng từ đã dùng cho khoản công nợ này. Hãy kiểm tra lịch sử thanh toán.')
      if(conflict?.code==='pending_reversal') throw Error('Kỳ công nợ đang có yêu cầu hủy/đảo đợt thanh toán chờ duyệt. Hãy xử lý yêu cầu này trước khi ghi thêm thanh toán.')
      if(conflict?.code==='already_reversed') throw Error('Đợt thanh toán này đã được hủy/đảo trước đó.')
      if(conflict?.code==='not_reversible') throw Error('Thông tin yêu cầu không khớp đợt thanh toán gốc. Hãy tải lại và kiểm tra chứng từ.')
      if(conflict?.code==='already_resolved') throw Error('Yêu cầu hủy/đảo này đã được xử lý trước đó. Bấm Tải lại để xem trạng thái mới nhất.')
      throw Error(approval?'Phiên vừa thay đổi hoặc đã bị thay thế. Hãy tải lại để kiểm tra.':'Công nợ vừa thay đổi. Hãy tải lại để kiểm tra.')
    }
    if(approval&&result.status===400) throw Error('Kiểm tra số tiền, hạn thanh toán, lý do giải trình và mã chứng từ.')
    if(payable&&result.status===400){
      const bad=await result.json().catch(()=>null)
      if(bad?.code==='future_paid_date') throw Error('Ngày thanh toán thực tế không được sau hôm nay theo giờ Việt Nam.')
      if(bad?.code==='overpay'&&bad.remaining)
        throw Error('Số tiền thanh toán vượt quá số dư còn phải trả ('+BigInt(bad.remaining).toLocaleString('vi-VN')+' đ).')
      if(bad?.code==='reason_required') throw Error('Nhập lý do dài từ 5 đến 300 ký tự.')
      if(bad?.code==='not_reversible') throw Error('Chỉ có thể yêu cầu hủy/đảo đợt thanh toán gốc còn hiệu lực.')
      throw Error('Kiểm tra lại số tiền, ngày thanh toán, hạn thanh toán, lý do hoặc mã chứng từ.')
    }
    if(result.status===409 && path.startsWith('reconciliations?')){
      const conflict=await result.json().catch(()=>null)
      if(conflict?.code==='latest_changed')throw Error('Kỳ này đã có phiên mới. Kiểm tra Lịch sử, sau đó mở lại Nhập dữ liệu nếu cần lập phiên tiếp theo.')
      if(conflict?.code==='period_locked') throw Error(conflict.state==='Confirmed'?
        'Kỳ đã xác nhận. Hãy yêu cầu trả về trong mục Phê duyệt trước khi lập phiên mới.':
        'Kỳ đã khóa sau khi duyệt. Xem trạng thái trong mục Phê duyệt.')
    }
    if(result.status===409 && path.includes('contracts/')) throw Error('Kỳ giá trùng với hợp đồng khác hoặc đã được thay. Kiểm tra lại các tháng hiệu lực.')
    if(result.status===409 && path.includes('expectedContractId=')) throw Error('Đơn giá vừa thay đổi. Mở lại Nhập dữ liệu để kiểm tra giá trước khi lưu.')
    if(path.endsWith('/purge') && result.status===403) throw Error('Mã xác thực không hợp lệ hoặc đã được dùng. Hãy đợi mã mới.')
    throw Error(errors[result.status]??'Chưa hoàn tất. Kiểm tra kết nối và lịch sử trước khi thử lại.')
  }
  return await result.json().catch(interrupted)
}
