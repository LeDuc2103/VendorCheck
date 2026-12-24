import {useEffect,useRef,useState} from 'react'
import {request} from './api.ts'
import type {Order} from './subscription.ts'

// Only the authenticated catalogue can confirm payment. A watch response wakes
// the page up, and an independent API lookup never blocks the webhook path.
export function usePaymentUpdates(order:Order|undefined,api:boolean,review:boolean,
  serverNow:string|undefined,nextCheckAt:string|null|undefined,refresh:()=>Promise<void>){
  const [checking,setChecking]=useState(false)
  const [notice,setNotice]=useState('')
  const manual=useRef<()=>void>(()=>{})
  useEffect(()=>{
    setNotice('')
    setChecking(false)
    if(!order&&!review)return
    let closed=false,checkingApi=false,refreshing=false,again=false
    let watchTimer:number|undefined,checkTimer:number|undefined
    let connection:AbortController|undefined
    const lifetime=new AbortController()
    // Convert the server's deadline to a relative delay, even if the device clock
    // is wrong. A manual refresh or tab switch must not restart a full interval.
    const age=order&&serverNow?Date.parse(serverNow)-Date.parse(order.createdAt):0
    let due=nextCheckAt&&serverNow?Date.now()+Date.parse(nextCheckAt)-Date.parse(serverNow):0
    const code=order?.code
    async function reload(){
      if(closed||document.hidden)return
      if(refreshing){again=true;return}
      refreshing=true
      do{again=false;await refresh()}while(again&&!closed&&!document.hidden)
      refreshing=false
    }
    async function watch(){
      if(closed||document.hidden||!code||connection)return
      const current=new AbortController()
      connection=current
      let delay=0
      try{
        const {changed}=await request<{changed:boolean}>('subscriptions/watch',{code},
          {signal:AbortSignal.any([current.signal,AbortSignal.timeout(20000)])})
        if(current.signal.aborted)return
        if(changed){await reload();delay=500}
      }catch{
        if(current.signal.aborted)return
        // A proxy or older server may not support the waiting request.
        await reload()
        delay=2000
      }finally{
        if(connection===current){
          connection=undefined
          if(!closed&&!document.hidden)watchTimer=window.setTimeout(watch,delay)
        }
      }
    }
    function schedule(){
      window.clearTimeout(checkTimer)
      if(closed||document.hidden||!api||!code||checkingApi)return
      const wait=due?due-Date.now():5000-age
      checkTimer=window.setTimeout(()=>void check(),Math.max(0,wait))
    }
    async function check(manualCheck=false){
      if(closed||document.hidden||checkingApi)return
      if(!api||!code){await reload();return}
      if(Date.now()<due){
        schedule()
        if(manualCheck){
          setNotice('Trang sẽ tự kiểm tra tiếp. Nếu đã chuyển tiền, vui lòng không chuyển lại.')
          await reload()
        }
        return
      }
      window.clearTimeout(checkTimer)
      checkingApi=true
      if(manualCheck){setChecking(true);setNotice('Đang kiểm tra giao dịch…')}
      try{
        const {result,retryAfterMs}=await request<{result:string,retryAfterMs?:number}>('subscriptions/check',{code},
          {signal:AbortSignal.any([lifetime.signal,AbortSignal.timeout(8000)])})
        if(closed)return
        due=Date.now()+Math.max(100,retryAfterMs??5000)
        if(result==='refresh'||manualCheck)await reload()
        if(!closed&&manualCheck)setNotice(result==='unavailable'?'Chưa kết nối được SePay. Trang vẫn chờ xác nhận, vui lòng không chuyển lại.':
          'Chưa có xác nhận mới. Nếu đã chuyển tiền, vui lòng không chuyển lại.')
      }catch{
        due=Date.now()+5000
        if(!closed&&manualCheck){
          setNotice('Chưa tra cứu được. Trang vẫn chờ thông báo từ SePay.')
          await reload()
        }
      }finally{
        checkingApi=false
        if(!closed){
          setChecking(false)
          schedule()
        }
      }
    }
    manual.current=()=>void check(true)
    function resume(){
      if(document.hidden){
        window.clearTimeout(watchTimer)
        window.clearTimeout(checkTimer)
        connection?.abort()
        connection=undefined
        return
      }
      void reload()
      void watch()
      if(api&&code)void check()
    }
    if(!document.hidden&&code){
      void watch()
      schedule()
    }
    document.addEventListener('visibilitychange',resume)
    window.addEventListener('focus',resume)
    window.addEventListener('online',resume)
    return ()=>{
      closed=true
      manual.current=()=>{}
      lifetime.abort()
      connection?.abort()
      window.clearTimeout(watchTimer)
      window.clearTimeout(checkTimer)
      document.removeEventListener('visibilitychange',resume)
      window.removeEventListener('focus',resume)
      window.removeEventListener('online',resume)
    }
  },[order?.code,api,review])
  return {checking,notice,check:()=>manual.current()}
}
