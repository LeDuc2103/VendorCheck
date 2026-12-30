// Run only via tests/api.ps1 -Load. No configurable target, credentials or real delivery.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {freemem} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'
import {mockDelivery} from './mock-delivery.ts'
import {prepare,rates} from './load-data.ts'

const api='https://127.0.0.1:5191/api/v1/'
const roles=['Owner','Reconciler','Manager','Accountant'] as const
type Role=typeof roles[number]
type Tenant={id:string,vendor:string,contract:string,cookie:Record<Role,string>,run:string}
type Batch=Awaited<ReturnType<typeof prepare>>
type User={tenant:Tenant,role:Role,email:string,password:string}
type Observation={op:string,ms:number,status:number,bytes:number,ok:boolean}

const blank='00000000-0000-0000-0000-000000000000'
const costs='reconciliations/costs?through=2026-12-01'
const approval=(t:Tenant)=>'reconciliations/'+t.run+'/approval'
const pay=(t:Tenant)=>'payables/'+t.run+'/payments'
const save=(t:Tenant,month:string)=>'reconciliations?'+new URLSearchParams({vendorId:t.vendor,month,
  expectedContractId:t.contract,expectedLatestRunId:blank})

let log:Observation[]=[],active=0,peak=0,minFree=Infinity,failed=false
const fullLoad:Observation[]=[]
let requests=0,elapsed=0
const free=()=>Math.floor(freemem()/1048576)
function room(){
  minFree=Math.min(minFree,free())
  if(minFree<768)throw new RangeError('Low free memory, stopping before next request')
}
function summary(rows:Observation[]){
  const sorted=rows.map(r=>r.ms).sort((a,b)=>a-b)
  const q=(rank:number)=>Math.round(sorted[Math.ceil(rank*sorted.length)-1]??0)
  return {n:rows.length,errors:rows.filter(r=>!r.ok).length,p50:q(.5),p95:q(.95),p99:q(.99),max:q(1),
    bytes:rows.reduce((s,r)=>s+r.bytes,0)}
}

// Wait for every client to finish even on failure. Never overlap teardown and writes.
async function together<T>(tasks:Promise<T>[]){
  const results=await Promise.allSettled(tasks)
  const failure=results.find(r=>r.status==='rejected')
  if(failure)throw failure.reason
  return results.map(r=>(r as PromiseFulfilledResult<T>).value)
}
async function phase(name:string,work:()=>Promise<void>){
  assert.equal(active,0)
  log=[];peak=0;minFree=free();failed=false
  console.log('BEGIN',name)
  const start=performance.now()
  const sampler=setInterval(()=>{minFree=Math.min(minFree,free())},250)
  let complete=false
  try{
    room()
    await work()
    room()
    if(name.includes('-40'))assert.equal(peak,40)
    complete=true
  }
  finally{
    clearInterval(sampler)
    const ms=Math.round(performance.now()-start)
    requests+=log.length
    elapsed+=ms
    if(name.startsWith('large-40-'))fullLoad.push(...log)
    const detail=Object.fromEntries([...new Set(log.map(r=>r.op))].map(op=>[op,summary(log.filter(r=>r.op===op))]))
    const http=Object.fromEntries([...new Set(log.map(r=>r.status))].map(s=>[s,log.filter(r=>r.status===s).length]))
    console.log('LOAD',JSON.stringify({name,complete,ms,peak,minFree,reqSec:+(log.length*1000/Math.max(1,ms)).toFixed(1),
      ...summary(log),http,detail}))
  }
}

async function hit(op:string,path:string,cookie:string,body?:object,expected=200,upload?:Batch){
  room()
  const headers:Record<string,string>={'X-VendorCheck':'1','Content-Type':'application/json',Cookie:cookie}
  const data=upload?upload.encoded.body:body?JSON.stringify(body):undefined
  if(upload?.encoded.compressed)headers['Content-Encoding']='gzip'
  const row:Observation={op,status:0,ms:0,bytes:0,ok:false}
  const start=performance.now()
  peak=Math.max(peak,++active)
  try{
    const res=await fetch(api+path,{headers,method:data?'POST':'GET',body:data,signal:AbortSignal.timeout(60000),redirect:'error'})
    row.status=res.status
    const bytes=await res.arrayBuffer()
    row.bytes=bytes.byteLength
    if(res.status!==expected&&!(expected===409&&res.status===200))throw Error(op+' HTTP '+res.status)
    const value=bytes.byteLength?JSON.parse(Buffer.from(bytes).toString()):null
    row.ok=true
    return {status:res.status,value,cookie:(res.headers.get('set-cookie')??'').split(';')[0],
      retry:Number(res.headers.get('retry-after')),limit:res.headers.get('x-vendorcheck-limit')}
  }catch(e){failed=true;throw e}
  finally{row.ms=performance.now()-start;active--;log.push(row)}
}
const get=async(op:string,path:string,cookie:string)=>(await hit(op,path,cookie)).value
const post=async(op:string,path:string,cookie:string,body:object)=>(await hit(op,path,cookie,body)).value

async function login(mail:Awaited<ReturnType<typeof mockDelivery>>,email:string,password:string,newPassword=randomUUID()){
  const loginPath='auth/login',data={email,password,newPassword}
  await hit('temporary',loginPath,'',{email,password},428)
  await hit('methods',loginPath,'',data,202)
  const sent=await hit('send',loginPath,'',{...data,channel:'email'},202)
  const to=email==='admin@vendorcheck.local'?'admin@example.invalid':email
  const msgs=mail.messages.filter(m=>m.to===to&&m.channel==='email')
  assert.equal(msgs.length,1)
  const res=await hit('verify',loginPath,'',{...data,challengeId:sent.value.challengeId,code:msgs[0].code})
  assert.ok(res.cookie.startsWith('VendorCheck.Test='))
  return res.cookie
}

async function seed(mail:Awaited<ReturnType<typeof mockDelivery>>,tenants:Tenant[],users:User[]){
  const password=randomUUID()
  execFileSync('dotnet',['backend/bin/Release/net10.0/VendorCheck.Api.dll','--init-admin'],
    {input:password+'\n',stdio:'pipe',timeout:30000,windowsHide:true})
  const admin=await login(mail,'admin@vendorcheck.local',password)
  for(let i=0;i<10;i++){
    const company=await post('company','admin/companies',admin,{name:'Load '+i,plan:'Basic',accessUntil:'2099-12-31'})
    const base='admin/companies/'+company.tenantId
    const {vendorId}=await post('vendor',base+'/vendors',admin,{code:'QA'+i,name:'Vendor '+i})
    const tenant:Tenant={id:company.tenantId,vendor:vendorId,cookie:{} as Tenant['cookie'],contract:'',run:''}
    tenants.push(tenant)
    for(const role of roles){
      const email='load'+i+'-'+role.toLowerCase()+'@example.invalid'
      const u=await post('account',base+'/users',admin,{email,workRole:role,phone:'+120255501'+String(users.length).padStart(2,'0')})
      users.push({tenant,role,email,password:u.password})
    }
  }
}

async function browse(t:Tenant,r:Role){
  const cookie=t.cookie[r]
  if(r==='Owner'){
    const items=await get('costs',costs,cookie)
    assert.ok(items.length>0&&items.every((i:{vendorId:string})=>i.vendorId===t.vendor))
  }else if(r==='Manager'){
    const info=await get('review',approval(t),cookie)
    assert.ok(info.latest&&info.basis.expected)
  }else if(r==='Accountant'){
    const list=await get('debts','payables',cookie)
    assert.ok(list.items.every((i:{vendorId:string})=>i.vendorId===t.vendor))
  }else{
    const list=await get('history','reconciliations',cookie)
    assert.ok(list.runs.length>0&&list.runs.every((i:{vendorId:string})=>i.vendorId===t.vendor))
  }
}
async function readers(tenants:Tenant[],duration:number){
  const start=performance.now()
  await together(tenants.flatMap(t=>roles.map(async r=>{
    let nextCheck=start+10000
    do{
      if(performance.now()>=nextCheck){
        const me=await get('session','auth/me',t.cookie[r])
        assert.ok(me.tenantId===t.id&&me.workRole===r)
        nextCheck+=10000
      }
      await browse(t,r)
      await delay(750)
    }while(!failed&&performance.now()-start<duration)
  })))
}

// One request at a time per account. Peers keep working while writes are in flight.
async function mixed(tenants:Tenant[],writers:Role[],write:(t:Tenant)=>Promise<void>){
  let done=false
  const writes=together(tenants.map(write)).then(()=>{}).finally(()=>{done=true})
  const peers=tenants.flatMap(t=>roles.filter(r=>!writers.includes(r)).map(async r=>{
    do{
      await browse(t,r)
      if(!done)await delay(750)
    }while(!done&&!failed)
  }))
  await together([writes,...peers])
}
function verifySummary(s:any,b:Batch){
  assert.equal(s.paired,b.n)
  assert.equal(s.changed,b.n/5)
  assert.equal(s.matched,b.n*0.8)
  assert.equal(s.higher,String(b.higher))
  assert.equal(s.lower,String(b.lower))
}
function verifyUpload(saved:any,b:Batch){
  const {summary,review:r}=saved
  assert.equal(saved.version,1)
  verifySummary(summary,b)
  assert.equal(r.expected,String(b.total))
  assert.equal(r.requested,String(b.total+b.higher-b.lower))
}
async function upload(t:Tenant,b:Batch,month:string){
  const {value}=await hit('save',save(t,month),t.cookie.Reconciler,undefined,200,b)
  verifyUpload(value,b)
  t.run=value.runId
}

async function race(t:Tenant,roles:[Role,Role],op:'submit'|'partial'|'approve',path:string,body?:object,batch?:Batch){
  const pair=await together(roles.map(role=>hit(op,path,t.cookie[role],body,409,batch)))
  assert.deepEqual(pair.map(x=>x.status).sort(),[200,409])
  const conflict=pair.find(x=>x.status===409)!.value
  if(op==='submit')assert.equal(conflict.code,'latest_changed')
  if(op==='partial'){
    assert.equal(conflict.code,'stale_sequence')
    assert.equal(conflict.currentSequence,1)
  }
  return pair.find(x=>x.status===200)!.value
}

async function workflow(tenants:Tenant[],batch:Batch){
  const total=String(batch.total),half=String(batch.total/2)
  await phase('confirm',()=>mixed(tenants,['Reconciler'],async t=>{
    const result=await post('confirm',approval(t),t.cookie.Reconciler,
      {action:'confirm',from:'Pending',amount:total,note:'Load test contract total'})
    assert.equal(result.state,'Confirmed')
  }))
  await phase('approve-race',()=>mixed(tenants,['Manager','Owner'],async t=>{
    const result=await race(t,['Manager','Owner'],'approve',approval(t),{action:'approve',from:'Confirmed'})
    assert.equal(result.state,'Approved')
  }))
  await phase('payment-race',()=>mixed(tenants,['Accountant','Owner'],async t=>{
    const part=await race(t,['Accountant','Owner'],'partial',pay(t),{amount:half,reference:'QA-01',expectedSequence:0})
    assert.equal(part.remainingAmount,half)
    assert.equal(part.sequence,1)
  }))
  await phase('settle',()=>mixed(tenants,['Accountant'],async t=>{
    const paid=await post('settle',pay(t),t.cookie.Accountant,{amount:half,reference:'QA-02',expectedSequence:1})
    assert.equal(paid.paidAmount,total)
    assert.equal(paid.remainingAmount,'0')
    assert.equal(paid.state,'Paid')
  }))
  await phase('verify',async()=>{
    await together(tenants.map(async t=>{
      const info=await get('ledger',approval(t),t.cookie.Owner)
      assert.deepEqual(info.events.map((e:{state:string})=>e.state),['Pending','Confirmed','Approved','Paid'])
      assert.equal(info.payable.paidAmount,total)
      assert.equal(info.payable.remainingAmount,'0')
      assert.deepEqual(info.payments.map((p:{reference:string,amount:string})=>[p.reference,p.amount]),[['QA-01',half],['QA-02',half]])
      const report=await get('export','payables?includePayments=true',t.cookie.Accountant)
      assert.equal(report.items.length,1)
      assert.equal(report.items[0].runId,t.run)
      assert.equal(report.payments.length,2)
    }))
  })
}

// A fresh test API has seen four admin requests plus four steps for each of the 40 accounts.
async function loginLimits(users:User[]){
  const path='auth/login'
  const {email,password}=users[0]
  const credentials={email,password}
  const other={email:users[1].email,password:users[1].password}
  function limited(res:Awaited<ReturnType<typeof hit>>){
    assert.equal(res.cookie,'')
    assert.equal(res.limit,'login')
    assert.ok(res.retry>=1&&res.retry<=60)
  }
  // All 12 must be available again after the first OTP. Looking up methods does not reset them.
  await together(Array.from({length:12},()=>hit('methods',path,'',credentials,202)))
  limited(await hit('email-limit',path,'',{email:email.toUpperCase(),password},429))
  await hit('other-account',path,'',other,202)
  // Invalid models use the IP budget but never reach password verification or send OTP.
  const remaining=240-4*(users.length+1)-14
  for(let i=0;i<remaining;i++)await hit('invalid-model',path,'',{},400)
  limited(await hit('ip-limit',path,'',other,429))
}

async function main(){
  assert.ok(/^vendorcheck_test_[a-f0-9]{32}$/.test(process.env.VC_TEST_DATABASE??''),'Use npm run test:load')
  if(free()<1536)throw new RangeError('Need at least 1.5 GiB of available memory')
  console.log('Local API and mock OTP only. See docs/kiem-thu-tai.md.')
  const loginOnly=process.argv.includes('--login-only')
  const tenants:Tenant[]=[],users:User[]=[]
  const mail=await mockDelivery()
  try{
    await phase('setup',()=>seed(mail,tenants,users))
    await phase('login-40',async()=>{
      const times=await together(users.map(async u=>{
        const start=performance.now()
        const replacement=randomUUID()
        u.tenant.cookie[u.role]=await login(mail,u.email,u.password,replacement)
        u.password=replacement
        return Math.round(performance.now()-start)
      }))
      times.sort((a,b)=>a-b)
      assert.equal(mail.messages.length,41)
      assert.equal(new Set(users.map(u=>u.tenant.cookie[u.role])).size,40)
      console.log('LOGIN',JSON.stringify({flows:40,p50:times[19],p95:times[37],max:times[39]}))
    })
    if(loginOnly){
      await phase('login-limits',()=>loginLimits(users))
      assert.equal(mail.messages.length,41)
      console.log('PASS 40 logins, email reset after OTP, shared IP, 12 per email, 240 per IP, Retry-After')
      return
    }
    const small=await prepare(1000),large=await prepare(10000)
    assert.ok(large.encoded.compressed)
    await phase('contracts',async()=>{
      await together(tenants.map(async t=>{
        const res=await post('contract','contracts/'+t.vendor,t.cookie.Owner,
          {terms:{code:'QA',startMonth:'2025-01-01',endMonth:'2026-12-01',...rates}})
        t.contract=res.contractId
      }))
    })
    await phase('seed-1000',async()=>{await together(tenants.map(t=>upload(t,small,'2026-01-01')))})
    for(const count of [1,5,10])await phase('read-'+count*4,()=>readers(tenants.slice(0,count),5000))

    // Diagnostic control using the same input without persisting rows or pricing contracts.
    await phase('preview-40',()=>mixed(tenants,['Reconciler'],async t=>{
      const res=await hit('preview','reconciliations/preview',t.cookie.Reconciler,undefined,200,large)
      verifySummary(res.value,large)
    }))

    // The early ramp uses earlier months outside the 12-month costs view.
    const waves:[number,string][]=[[1,'2025-09'],[2,'2025-10'],[5,'2025-11'],[10,'2026-02'],[10,'2026-03'],[10,'2026-04']]
    for(const [count,period] of waves){
      await phase('large-'+count*4+'-'+period,()=>mixed(tenants.slice(0,count),['Reconciler'],
        t=>upload(t,large,period+'-01')))
    }

    await workflow(tenants,large)
    await phase('detail-40',()=>mixed(tenants,['Reconciler'],async t=>{
      const detail=await get('open','reconciliations/'+t.run+'?includeContract=true',t.cookie.Reconciler)
      assert.equal(detail.rows.length,large.n*2)
      assert.equal(detail.review.lines.length,large.n)
      assert.equal(detail.review.expected,String(large.total))
    }))
    await phase('sustained-40',()=>readers(tenants,30000))
    await phase('save-race',()=>mixed(tenants,['Owner','Reconciler'],async t=>{
      const result=await race(t,['Owner','Reconciler'],'submit',save(t,'2026-05-01'),undefined,small)
      verifyUpload(result,small)
    }))
    await phase('audit',async()=>{
      await together(tenants.map(async(t,i)=>{
        const list=await get('history','reconciliations',t.cookie.Owner)
        const months=waves.filter(([n])=>i<n).length+2
        assert.equal(list.runs.length,months)
        assert.equal(new Set(list.runs.map((r:{month:string})=>r.month)).size,months)
        assert.ok(list.runs.every((r:{vendorId:string,version:number})=>r.vendorId===t.vendor&&r.version===1))
        const totals=await get('costs',costs,t.cookie.Owner)
        assert.equal(totals.length,5)
        for(const item of totals){
          const b=['2026-01-01','2026-05-01'].includes(item.month)?small:large
          assert.equal(item.factory,String(b.total))
          assert.equal(item.invoiced,String(b.total+b.higher-b.lower))
        }
        await hit('isolation',approval(tenants[(i+1)%tenants.length]),t.cookie.Manager,undefined,404)
      }))
    })
    // Pool individual requests across the three full waves, never their percentiles.
    const saves=summary(fullLoad.filter(r=>r.op==='save'))
    assert.equal(saves.n,30)
    console.log('TOTAL',JSON.stringify({requests,phaseMs:elapsed,saves,readsDuringSaves:summary(fullLoad.filter(r=>r.op!=='save'))}))
    if(saves.p95>=10_000){
      console.error('The p95 for 30 concurrent-wave saves must be below 10 seconds.')
      throw Error('Save latency exceeded')
    }
    console.log('PASS 10 tenants, 40 accounts, 30 expected conflicts, 10 cross-tenant denials, totals and ledgers matched')
  }finally{mail.close()}
}

main().catch(e=>{
  // Never print response bodies, cookies, codes or database connection details.
  if(e instanceof RangeError&&/^(Low free memory|Need at least 1.5 GiB)/.test(e.message))console.error(e.message)
  console.error('Load test failed',e?.name,e?.code??'',e?.stack?.match(/load(?:-data)?\.ts:\d+/)?.[0]??'')
  process.exitCode=1
})
