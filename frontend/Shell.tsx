import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react'
import {Building2,LogOut,Menu,ShieldCheck,X,type LucideIcon} from 'lucide-react'
import {roleNames} from './approval.ts'
import type {Account} from './Auth.tsx'
import mark from './vendorcheck.svg'

export function Brand({logo=mark}:{logo?:string}){
  return <div className="vc-brand"><img width="36" height="36" src={logo} alt=""/>
    <span>Vendor<strong>Check</strong></span></div>
}
export function Copyright(){
  return <footer className="vc-footer">© {new Date().getFullYear()} <strong>LÊ VĂN TÚC</strong> · Bảo lưu mọi quyền.</footer>
}

export type Destination={name:string,icon:LucideIcon,go:()=>void,group?:string,quick?:boolean}
type ShellProps={account:Account,logout:()=>void,current:string,items:Destination[],busy:boolean,children:ReactNode}

export function Shell({account,logout,current,items,busy,children}:ShellProps){
  const admin=account.role==='Admin'
  const role=admin?'Quản trị hệ thống':roleNames[account.workRole]
  const [drawer,setDrawer]=useState(false)
  const dialog=useRef<HTMLDialogElement>(null)
  const main=useRef<HTMLElement>(null)
  const active=useRef(current)
  const identity=account.email.split('@')[0].split(/[._-]+/).filter(Boolean)
  const initials=(identity.length>1?identity[0][0]+identity.at(-1)![0]:account.email.slice(0,2)).toUpperCase()
  useLayoutEffect(()=>{
    if(current===active.current)return
    active.current=current
    window.scrollTo(0,0)
    main.current?.focus({preventScroll:true})
  },[current])
  useEffect(()=>{
    if(!drawer)return
    const node=dialog.current!
    node.showModal()
    const wide=window.matchMedia('(min-width: 761px)')
    const close=()=>{if(wide.matches)node.close()}
    wide.addEventListener('change',close)
    return ()=>wide.removeEventListener('change',close)
  },[drawer])
  function closeMenu(){
    dialog.current?.close()
    setDrawer(false)
  }
  function entry(item:Destination){
    const Icon=item.icon
    return <button type="button" key={item.name} aria-current={item.name===current?'page':undefined}
      disabled={busy} onClick={()=>{if(drawer)closeMenu();item.go()}}><Icon aria-hidden="true"/><span>{item.name}</span></button>
  }
  const sidebar=<>
    <div className="rail-head"><Brand/>
      <button className="rail-close" type="button" aria-label="Đóng menu" onClick={closeMenu}><X/></button>
    </div>
    <div className="rail-account"><strong>{role}</strong><span>{account.email}</span></div>
    <nav aria-label={admin?'Quản trị hệ thống':'Điều hướng chính'}>
      {items.map(item=><div key={item.name}>
        {item.group&&<div className="rail-label">{item.group}</div>}
        {entry(item)}
      </div>)}
    </nav>
    <div className="rail-bottom">
      {!admin&&<div className="rail-plan"><ShieldCheck/><div>Gói {account.plan}
        <span>{account.accessUntil?'Đến '+account.accessUntil.split('-').reverse().join('/'):'Không giới hạn thời gian'}</span></div></div>}
      <button type="button" disabled={busy} onClick={logout}><LogOut/><span>Đăng xuất</span></button>
    </div>
  </>
  return <div className={'workspace'+(admin?' admin':'')}>
    <a className="skip-link" href="#workspace-main">Đến nội dung chính</a>
    <div className="rail desktop-rail">{sidebar}</div>
    {drawer&&<dialog className="menu-dialog" ref={dialog} aria-label="Menu" onClose={()=>setDrawer(false)}
      onClick={e=>{if(e.target===e.currentTarget)closeMenu()}}>
      <div className="rail">{sidebar}</div>
    </dialog>}
    <div className="work-area">
      <header className="work-head">
        <button className="mobile-menu" type="button" aria-label="Mở menu" aria-haspopup="dialog"
          aria-expanded={drawer} onClick={()=>setDrawer(true)}><Menu/></button>
        <div className="work-company">{admin?<ShieldCheck/>:<Building2/>}
          <strong title={admin?'VendorCheck':account.company}>{admin?'VendorCheck':account.company}</strong>
        </div>
        <div className="work-user" title={account.email}>
          <span className="avatar" aria-hidden="true">{initials}</span>
          <div><strong>{role}</strong><span>{account.email}</span></div>
        </div>
      </header>
      <main ref={main} tabIndex={-1} id="workspace-main">
        {children}
      </main>
      <Copyright/>
    </div>
    <nav className="mobile-nav" aria-label="Truy cập nhanh">{items.filter(i=>i.quick).map(entry)}
      <button type="button" aria-haspopup="dialog" aria-expanded={drawer} onClick={()=>setDrawer(true)}>
        <Menu/><span>Menu</span></button>
    </nav>
  </div>
}
