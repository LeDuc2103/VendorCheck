// All data is synthetic. This runs before React starts in the browser.
export function fixture(){
  const params=new URLSearchParams(location.search)
  const role=params.get('role')||'Owner'
  const today='2026-12-22'
  const long=params.has('long')
  const name=long?'Doanh nghiệp '+ 'D'.repeat(152):'Công ty TNHH Minh Phát'
  const user={userId:'demo',role:role==='Admin'?'Admin':'Owner',workRole:role,email:'demo@example.invalid',company:name,plan:params.has('upgrade')?'Basic':'Pro',accessUntil:'2027-06-30',daysLeft:190}
  if(params.has('expired'))Object.assign(user,{renewalOnly:true,accessUntil:'2026-12-01',daysLeft:-21})
  const plans=[{name:'Trial',users:2,vendors:3},{name:'Basic',users:5,vendors:10},{name:'Pro',users:null,vendors:null}]
  const prices=plans.slice(1).flatMap(({name:plan})=>[1,3,6,12].map(months=>({plan,months,revision:0,
    amount:plan==='Pro'?months*100000:params.has('upgrade')?months*65000:null,
    until:plan==='Pro'||params.has('expired')?'2027-07-31':null})))
  let order
  const vendors=['An Phú','Tân Thành','Hoàng Minh','Đông Nam','Đại Phát','Quang Huy','Nam Sơn','Hòa Bình']
    .map((v,i)=>({vendorId:String(i),code:'NT-0'+(i+1),name:'Dịch vụ '+v+(long?'X'.repeat(120):''),isArchived:false}))
  const runs=vendors.map(({vendorId,code,name},i)=>{
    const state=['Confirmed','Approved','Returned','Pending','Approved','Approved','Paid','Confirmed'][i]
    return {runId:vendorId,code,vendorId,vendor:name,createdAt:today,version:1,month:'2026-11-01',state,
      preparedByMe:i===7,matched:30,changed:1,missingFactory:0,missingVendor:0,duplicate:0,paired:30,net:'1300000',
      payableTotal:['Approved','Paid'].includes(state)?long?'9007199254740993000001':'132500000':null,
      payablePaid:state==='Paid'?(long?'9007199254740993000001':'132500000'):i===1?'31000000':'0',dueDate:i===1?'2026-12-19':i===5?'2026-12-24':null}
  })
  const catalog={today,vendors,runs,contracts:[]}
  const items=runs.filter(r=>r.payableTotal).map(r=>({...r,totalAmount:r.payableTotal,paidAmount:r.payablePaid,
    remainingAmount:String(BigInt(r.payableTotal)-BigInt(r.payablePaid)),status:r.state==='Paid'?'Paid':r.payablePaid==='0'?'Unpaid':'Partial',
    paymentCount:0,approvedAt:today,paidAt:r.state==='Paid'?today:null,lastPaidDate:null}))
  window.writes=[]
  let limitFirstLogin=true
  window.checks=0
  window.checkTimes=[]
  window.watches=0
  const lead={id:'trial',company:name,contact:'Khách thử nghiệm',email:'demo@example.invalid',phone:'+12025550101',createdAt:new Date().toISOString(),
    source:'facebook',interest:'Trial',status:'New',tenantId:null}
  window.fetch=async(path,options={})=>{
    const url=path.replace('/api/v1/','').split('?')[0]
    if(url==='trial-requests'){
      window.writes.push({url,data:JSON.parse(options.body)})
      if(window.writes.length===1)return new Response('',{status:429})
      return Response.json({received:true},{status:202})
    }
    if(url==='admin/trial-requests')return Response.json({items:[lead],counts:[{source:lead.source,status:lead.status,count:1}]})
    if(url==='admin/trial-requests/trial'){
      const data=JSON.parse(options.body)
      if(data.from!==lead.status)return new Response('',{status:409})
      if(data.action==='Grant')return Response.json({email:lead.email,tenantId:'sample',password:'test-only'})
      lead.status=data.action
      return Response.json({status:lead.status})
    }
    if(role==='guest'&&url==='auth/login'){
      if(limitFirstLogin){
        limitFirstLogin=false
        return new Response('',{status:429,headers:{'Retry-After':'1','X-VendorCheck-Limit':'login'}})
      }
      const body=JSON.parse(options.body)
      if(!body.newPassword)return new Response('',{status:428})
      const email={channel:'email',destination:'d***@example.invalid'}
      return Response.json(body.channel?{...email,challengeId:'demo',retryAfter:60}:
        {methods:[email,{channel:'sms',destination:'*****678'}],admin:false},{status:202})
    }
    if(url==='subscriptions/watch'){
      window.watches++
      if(params.has('offlineWatch'))return new Response('',{status:503})
      const {code}=JSON.parse(options.body)
      return new Promise((resolve,reject)=>{
        const timer=setInterval(()=>{
          if(!window.paid&&!window.review&&order?.code===code&&order.status==='Pending')return
          clearInterval(timer)
          resolve(Response.json({changed:true}))
        },25)
        options.signal.addEventListener('abort',()=>{clearInterval(timer);reject(options.signal.reason)},{once:true})
      })
    }
    if(url==='subscriptions/check'){
      window.checks++
      window.checkTimes.push(performance.now()-window.orderCreated)
      if(params.has('auto')&&window.checks===1){
        return Response.json(params.has('resume')?{result:'recent',retryAfterMs:700}:{result:'waiting',retryAfterMs:3000})
      }
      if(params.has('manual')||params.has('auto')){
        window.paid=true
        return Response.json({result:'refresh'})
      }
      return Response.json({result:'waiting'})
    }
    if(options.method==='POST'){
      if(url==='reconciliations'){
        window.writes.push({url,expected:new URL(path,location.href).searchParams.get('expectedLatestRunId')})
        if(window.writes.length===1)throw new TypeError('Connection lost')
        return Response.json({code:'latest_changed'},{status:409})
      }
      const data=JSON.parse(options.body)
      if(url==='admin/subscriptions/prices')Object.assign(prices.find(p=>p.months===data.months&&p.plan===data.plan),data)
      if(url==='subscriptions/orders'){
        window.orderCreated=performance.now()
        order={...data,code:'VCK0123456789ABCDEF',status:'Pending',
          createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+1800000).toISOString()}
      }
      if(url.endsWith('/cancel'))order.status='Cancelled'
      window.writes.push({url,data})
      return Response.json({state:'Approved'})
    }
    if(url==='auth/me'){
      window.sessionChecked=true
      return role==='guest'?new Response('',{status:401}):Response.json(user)
    }
    if(url==='admin/subscriptions')return Response.json({prices,receipts:[],orders:[],configuration:{ready:false}})
    if(url==='subscriptions'){
      if(window.review&&order?.status==='Pending')order.status='Review'
      if(window.paid&&order?.status==='Pending'){
        Object.assign(order,{status:'Paid',paidAt:new Date().toISOString(),accessUntil:'2027-07-31'})
        Object.assign(user,{renewalOnly:false,plan:order.plan,accessUntil:order.accessUntil,daysLeft:221})
      }
      const offers=user.plan==='Basic'?prices.map(p=>({...p,until:'2027-07-31'})):prices
      return Response.json({tenantRevision:0,plan:user.plan,prices:offers,accessUntil:user.accessUntil,now:new Date().toISOString(),today,
        configured:!params.has('disabled'),reconcile:params.has('manual')||params.has('auto'),orders:order?[order]:[],checkout:order?.status==='Pending'?
          {code:order.code,bank:'DemoBank',bin:'000000',accountNumber:'0000000000',holder:'DEMO TEST',
            nextCheckAt:params.has('resume')?new Date(Date.parse(order.createdAt)+1200).toISOString():null}:null})
    }
    if(url==='admin')return Response.json({today,companies:[{tenantId:'sample',name,accessUntil:'2027-06-30',plan:'Pro',isBlocked:false}],
      events:[],newTrials:lead.status==='New'?1:0,methods:[],users:[{...user,tenantId:'sample',email:'demo@example.invalid',workRole:'Owner'}],plans})
    if(url==='reconciliations'||url.endsWith('/data'))return Response.json(catalog)
    if(url.endsWith('/costs'))return Response.json(runs.map(r=>({...r,factory:'96000000',invoiced:'97000000',higher:'1000000',lower:'0'})))
    if(url.endsWith('/approval')){
      const run=runs.find(r=>r.runId===url.split('/')[1])
      return Response.json({today,latest:true,events:[{state:run.state,step:0,actorId:run.preparedByMe?'demo':'other',
        actorEmail:'demo@example.invalid',workRole:'Owner',createdAt:today,amount:'52000000'}],
        basis:{expected:'52000000',requested:'52000000',warnings:[]}})
    }
    if(url.endsWith('payables'))return Response.json({today,items})
    if(url.endsWith('reminders'))return Response.json({today,enabled:false,configured:true,summary:{count:2,overdue:1,dueToday:0,upcoming:1}})
    if(url.startsWith('payables/'))return Response.json({today,item:items.find(r=>r.runId===url.split('/')[1]),payments:[],reversals:[]})
    throw Error('Missing fixture for '+url)
  }
}
