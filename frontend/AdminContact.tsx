import {ArrowUpRight,Mail} from 'lucide-react'

// Only public, fixed values belong here. Never include sign-in fields in a support link.
const address='leduc2103@gmail.com'
export const supportEmail=address
const subject=encodeURIComponent('VendorCheck – Yêu cầu hỗ trợ')
const compose='https://mail.google.com/mail/?view=cm&fs=1&to='+encodeURIComponent(address)+'&su='+subject

export function AdminContact(){
  return <a className="admin-contact" href={compose} target="_blank" rel="noopener noreferrer"
    title="Soạn thư trong Gmail (mở tab mới)">Liên hệ quản trị viên<ArrowUpRight size={16} aria-hidden="true"/></a>
}

export function SignInHelp({initial}:{initial:boolean}){
  return <div className="signin-help">
    <div>{initial?'Cần tài khoản?':'Cần hỗ trợ?'} <AdminContact/></div>
    <a className="support-email" href={'mailto:'+address+'?subject='+subject} title="Mở ứng dụng email trên thiết bị">
      <Mail size={15} aria-hidden="true"/>{address}
    </a>
  </div>
}
