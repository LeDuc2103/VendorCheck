export type Price={plan:string,months:number,amount:number|null,revision:number,until?:string|null}
export type Order={code:string,plan:string,months:number,amount:number,status:string,createdAt:string,
  expiresAt:string,paidAt:string|null,accessUntil:string|null}
export type Checkout={code:string,bank:string,bin:string,accountNumber:string,holder:string,nextCheckAt?:string|null}
export type Catalogue={tenantRevision:number,plan:string,accessUntil:string|null,now:string,today:string,configured:boolean,reconcile?:boolean,
  prices:Price[],orders:Order[],checkout:Checkout|null}

export const terms=[1,3,6,12]
export const orderNames:Record<string,string>={Pending:'Chờ thanh toán',Paid:'Đã thanh toán',Expired:'QR hết hạn',
  Review:'Cần đối chiếu',Cancelled:'Đã hủy'}
export const when=(s:string|null)=>s?s.split('-').reverse().join('/'):'Không giới hạn'
export const time=(s:string)=>new Date(s).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short'})
export const money=(n:number|null)=>n===null?'Chưa mở bán':n.toLocaleString('vi-VN')+' đ'

// NAPAS 247 dynamic transfer to account, ASCII TLV, CRC-16/CCITT-FALSE.
export function vietQR(bin:string,account:string,amount:number,code:string){
  if(!/^[0-9]{6}$/.test(bin)||!(/^[A-Za-z0-9]{4,19}$/).test(account)||!Number.isSafeInteger(amount)||
     amount<1||amount>999999999999||!/^VCK[A-F0-9]{16}$/.test(code))throw Error('Thông tin chuyển khoản không hợp lệ.')
  const field=(id:string,value:string)=>id+String(value.length).padStart(2,'0')+value
  const destination=field('00',bin)+field('01',account)
  const info=field('00','A000000727')+field('01',destination)+field('02','QRIBFTTA')
  const payload='000201010212'+field('38',info)+'5303704'+field('54',String(amount))+'5802VN'+field('62',field('08',code))+'6304'
  let crc=0xffff
  for(const c of payload){
    crc^=c.charCodeAt(0)<<8
    for(let i=0;i<8;i++)crc=((crc<<1)^((crc&0x8000)?0x1021:0))&0xffff
  }
  return payload+crc.toString(16).padStart(4,'0').toUpperCase()
}
