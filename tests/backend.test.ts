import {createServer} from 'node:http'
import {once} from 'node:events'
import {createHmac} from 'node:crypto'
import {mockDelivery} from './mock-delivery.ts'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import {test, before, after} from 'node:test'
import assert from 'node:assert/strict'
import {samples,entries,suggest,compare,summarize} from '../frontend/check.ts'

assert.match(process.env.VC_TEST_DATABASE??'',/^vendorcheck_test_[a-f0-9]{32}$/)
const api='https://127.0.0.1:5191/api'
const delivery=await mockDelivery()
after(()=>delivery.close())
const phone='090 123 4567'
const adminPassword=crypto.randomUUID()
const adminEmail='admin@vendorcheck.local'
const email=crypto.randomUUID()+'@example.invalid'
const password=crypto.randomUUID()
let cookie='',admin='',company='',user='',vendor=''
const headers=()=>({'Content-Type':'application/json','X-VendorCheck':'1',Cookie:cookie})
async function request(path:string,session:string,body?:unknown,code=200){
  const r=await fetch(api+'/v1/'+path,{method:body===undefined?'GET':'POST',
    headers:{...headers(),Cookie:session},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)})
  assert.equal(r.status,code,path+' returned '+r.status)
  return r
}
async function sendOtp(body:object,channel='email'){
  const count=delivery.messages.length
  const r=await request('auth/login','',{...body,channel,to:'other@example.invalid',phone:'+12025550199'},202)
  assert.equal(r.headers.has('set-cookie'),false)
  const challenge=await r.json()
  assert.equal('code' in challenge,false)
  assert.equal(delivery.messages.length,count+1)
  const sent=delivery.messages.at(-1)!
  assert.equal(sent.channel,channel)
  assert.equal(sent.purge,false)
  assert.ok(challenge.destination!==sent.to)
  assert.equal(challenge.challengeId.length,32)
  return {challengeId:challenge.challengeId,code:sent.code}
}
async function login(email:string,password:string,newPassword?:string,code=200,channel='email'){
  const body={email,password,newPassword}
  const start=await request('auth/login','',body,code===200?202:code)
  assert.equal(start.headers.has('set-cookie'),false)
  if(code!==200)return ''
  const step=await start.json()
  assert.deepEqual(step.methods.map(m=>m.channel),['email','sms'])
  assert.equal('setupKey' in step,false)
  const answer=await sendOtp(body,channel)
  if(channel==='email')assert.equal(delivery.messages.at(-1)!.to,email===adminEmail?'admin@example.invalid':email)
  const r=await request('auth/login','',{...body,...answer})
  const header=r.headers.get('set-cookie')??''
  assert.match(header,/httponly/i)
  assert.match(header,/; secure/i)
  assert.match(header,/samesite=strict/i)
  return header.split(';')[0]
}
async function post(path:string,data={},code=200){
  return (await request('admin/'+path,admin,data,code)).json()
}
const companyPath=()=> 'companies/'+company

before(async()=>{
  const initial=crypto.randomUUID()
  execFileSync('dotnet',['backend/bin/Release/net10.0/VendorCheck.Api.dll','--init-admin'],{input:initial+'\n'})
  await login('admin@vendorcheck.local',initial,undefined,428)
  const setup={email:adminEmail,password:initial,newPassword:adminPassword}
  const challenge=await request('auth/login','',setup,202)
  assert.equal(challenge.headers.has('set-cookie'),false)
  assert.equal(delivery.messages.length,0)
  assert.equal((await challenge.json()).methods.length,2)
  await request('auth/login','',{...setup,channel:'authenticator'},400)
  const answer=await sendOtp(setup,'sms')
  assert.equal(delivery.messages.at(-1)!.to,'+12025550101')
  const resend=await request('auth/login','',{...setup,channel:'email'},429)
  assert.ok(Number(resend.headers.get('Retry-After'))>0)
  assert.equal(delivery.messages.length,1)
  await request('auth/login','',{...setup,...answer,code:'abc123'},401)
  await login(adminEmail,initial,undefined,428)
  const complete=await request('auth/login','',{...setup,...answer})
  const original=complete.headers.get('set-cookie')!.split(';')[0]
  await request('auth/login','',{email:adminEmail,password:adminPassword,...answer},401)
  admin=await login(adminEmail,adminPassword)
  await request('admin',original,undefined,401)
  company=(await post('companies',{name:'A',accessUntil:'2099-12-31'})).tenantId
  await request('admin/'+companyPath()+'/users',admin,{email},400)
  await request('admin/'+companyPath()+'/users',admin,{email,phone:'0123'},400)
  await request('admin/'+companyPath()+'/users',admin,{phone},400)
  const client=await post(companyPath()+'/users',{email,phone,role:'Admin'})
  user=client.userId
  await login(email,client.password,undefined,428)
  cookie=await login(email,client.password,password,200,'sms')
  assert.equal(delivery.messages.at(-1)!.to,'+84901234567')
  vendor=(await post(companyPath()+'/vendors',{code:'V',name:'Example'})).vendorId
})

test('đóng đăng ký, không tự nâng quyền, mật khẩu tạm và đăng xuất',async()=>{
  await request('auth/register','',{company:'x',email,password},404)
  await request('admin',cookie,undefined,403)
  await request('admin/companies',cookie,{name:'X'},403)
  await request('reconciliations',admin,undefined,403)
  const me=await (await request('auth/me',cookie)).json()
  assert.equal(me.tenantId,company)
  assert.equal(me.role,'Owner')
  assert.equal('passwordHash' in me,false)
  await request('admin/'+companyPath()+'/users',admin,{phone,email:email.toUpperCase()},409)
  const logout=await request('auth/logout',cookie,{},204)
  assert.match(logout.headers.get('set-cookie')??'',/VendorCheck.Test=;/)
  await request('auth/me',cookie,undefined,401)
  cookie=await login(email,password)
})

test('lưu phiên bản, kiểm tra chéo doanh nghiệp, khóa, nhật ký và gia hạn',async()=>{
  const rows={factory:[{...basic,row:5}],vendor:[{...basic,row:8,amount:100}]}
  const path='reconciliations?vendorId='+vendor+'&month=2026-12-01'
  const first=path+'&expectedLatestRunId=00000000-0000-0000-0000-000000000000'
  const raced=await Promise.all([1,2].map(()=>fetch(api+'/v1/'+first,
    {method:'POST',headers:{...headers(),Cookie:cookie},body:JSON.stringify(rows)})))
  assert.deepEqual(raced.map(r=>r.status).sort(),[200,409])
  assert.equal((await raced.find(r=>!r.ok)!.json()).code,'latest_changed')
  const one=await raced.find(r=>r.ok)!.json()
  assert.equal(one.version,1)
  const next=path+'&expectedLatestRunId='+one.runId
  const two=await (await request(next,cookie,rows)).json()
  assert.equal(two.version,2)
  assert.equal((await (await request(next,cookie,rows,409)).json()).code,'latest_changed')
  const list=await (await request('reconciliations',cookie)).json()
  assert.equal(list.runs.length,2)
  assert.equal(list.runs[0].net,'-119900')
  const detail='reconciliations/'+one.runId
  assert.deepEqual((await (await request(detail,cookie)).json()).map((r:any)=>r.rowNumber),[5,8])
  const revised={factory:[{...basic,row:6,ot:2}],vendor:[{...basic,row:9,amount:200}]}
  const three=await (await request(path,cookie,revised)).json()
  const anotherPeriod=await (await request(path.replace('12-01','11-01'),cookie,rows)).json()
  const extra=(await post(companyPath()+'/vendors',{code:'V2',name:'Example'})).vendorId
  const anotherVendor=await (await request(path.replace(vendor,extra),cookie,rows)).json()
  const comparePath='reconciliations/compare/'+one.runId+'/'+three.runId
  const auditCompare='admin/'+companyPath()+'/compare/'+one.runId+'/'+three.runId
  const costs='reconciliations/costs?through=2026-12-01'
  const adminCosts='admin/'+companyPath()+'/costs?through=2026-12-01'
  await request(costs,'',undefined,401)
  await request(costs,admin,undefined,403)
  await request(adminCosts,cookie,undefined,403)
  const summary=await (await request(costs,cookie)).json()
  assert.deepEqual(summary.map(r=>r.runId),[three.runId,anotherVendor.runId,anotherPeriod.runId])
  assert.deepEqual(summary[0],{runId:three.runId,vendorId:vendor,code:'V',vendor:'Example',month:'2026-12-01',
    version:3,paired:1,factory:'120000',invoiced:'200',higher:'0',lower:'119800'})
  const reason={reason:'Kiểm tra chỉnh sửa'}
  const pair=await (await request(comparePath,cookie)).json()
  assert.deepEqual(pair.before.map(r=>r.rowNumber),[5,8])
  assert.deepEqual(pair.after.map(r=>r.rowNumber),[6,9])
  assert.equal(pair.after[0].ot,2)
  assert.equal(pair.after[1].amount,200)
  await request(comparePath,'',undefined,401)
  await request(comparePath,admin,undefined,403)
  await request(auditCompare,cookie,reason,403)
  await request(auditCompare,admin,{reason:'ngắn'},400)
  await request(auditCompare+'/export',admin,{reason:' '},400)
  for(const [left,right] of [[one,one],[one,anotherVendor],[one,anotherPeriod],[three,two]]){
    const suffix='/compare/'+left.runId+'/'+right.runId
    await request('reconciliations'+suffix,cookie,undefined,404)
    await request('admin/'+companyPath()+suffix,admin,reason,404)
    await request('admin/'+companyPath()+suffix+'/export',admin,reason,404)
  }
  const b=(await post('companies',{name:'A',accessUntil:'2099-12-31'})).tenantId
  const other=await post('companies/'+b+'/users',{phone,email:crypto.randomUUID()+'@example.invalid'})
  const second=await login(other.email,other.password,crypto.randomUUID())
  assert.deepEqual(await (await request(costs+'&tenantId='+company,second)).json(),[])
  assert.deepEqual(await (await request(adminCosts.replace(company,b),admin)).json(),[])
  await request(detail,second,undefined,404)
  await request(comparePath,second,undefined,404)
  await request(auditCompare.replace(company,b),admin,reason,404)
  const events=async()=> (await (await request('admin',admin)).json()).events.filter(e=>e.action.includes('so sánh'))
  assert.equal((await events()).length,0)
  assert.deepEqual(await (await request(auditCompare,admin,reason)).json(),pair)
  assert.equal((await events()).length,2)
  await request(path,second,rows,404)
  assert.equal((await (await request('reconciliations',second)).json()).runs.length,0)
  const auditPath=companyPath()+'/runs/'+one.runId
  await request('admin/'+auditPath,admin,{reason:' '},400)
  assert.equal((await post(auditPath,{reason:'Test before lock'})).length,2)
  await post('users/'+user+'/block')
  await request(detail,cookie,undefined,401)
  await login(email,password,undefined,403)
  await post('users/'+user+'/unblock')
  await request(detail,cookie,undefined,401)
  cookie=await login(email,password)
  const access=companyPath()+'/access'
  await post(access,{blocked:true})
  await request(detail,cookie,undefined,401)
  await request(costs,cookie,undefined,401)
  assert.deepEqual(await (await request(adminCosts,admin)).json(),summary)
  await request(path,cookie,rows,401)
  await request('admin/'+auditPath,admin,{reason:' '},400)
  assert.equal((await post(auditPath,{reason:'Test support'})).length,2)
  const audit=await (await request('admin',admin)).json()
  assert.equal(audit.events.filter((e:any)=>e.targetId===one.runId && e.action==='Xem chi tiết đối soát').length,2)
  await request(comparePath,cookie,undefined,401)
  assert.deepEqual(await (await request(auditCompare,admin,reason)).json(),pair)
  assert.deepEqual(await (await request(auditCompare+'/export',admin,reason)).json(),{allowed:true})
  const logged=await events()
  assert.equal(logged.length,6)
  for(const id of [one.runId,three.runId]){
    const target=logged.filter(e=>e.targetId===id&&e.reason===reason.reason&&e.tenantId===company)
    assert.equal(target.filter(e=>e.action.startsWith('Xem')).length,2)
    assert.equal(target.filter(e=>e.action.startsWith('Yêu cầu xuất')).length,1)
  }
  assert.ok(audit.events.some((e:any)=>e.reason==='Test support' && e.targetId===one.runId))
  await post(access,{blocked:false})
  const activeBeforeExpiry=await login(email,password)
  await post(access,{accessUntil:'2020-01-01'})
  await request(detail,activeBeforeExpiry,undefined,401)
  const renewal=await login(email,password)
  assert.equal((await (await request('auth/me',renewal)).json()).renewalOnly,true)
  await request(detail,renewal,undefined,401)
  await request('payables',renewal,undefined,401)
  await request('reconciliations',renewal,undefined,401)
  await post(access,{accessUntil:'2099-12-31'})
  await request(detail,activeBeforeExpiry,undefined,401)
  cookie=await login(email,password)
  await request(detail,cookie)
  await post(companyPath()+'/vendors/'+vendor+'/archive')
  assert.deepEqual(await (await request(costs,cookie)).json(),summary)
  await request(path,cookie,rows,404)
  await request(detail,cookie)
  assert.deepEqual(await (await request(comparePath,cookie)).json(),pair)
  const reset=await post('users/'+user+'/reset')
  await request(detail,cookie,undefined,401)
  await login(email,password,undefined,401)
  cookie=await login(email,reset.password,crypto.randomUUID())
})

test('chi phí chỉ lấy phiên mới nhất, giữ tiền chính xác và loại dòng không ghép 1–1',async()=>{
  const v=(await post(companyPath()+'/vendors',{code:'COST',name:'Monthly'})).vendorId
  const save=async(month:string,factory:unknown[],items:unknown[])=>{
    const url='reconciliations?vendorId='+v+'&month='+month+'-01'
    return (await request(url,cookie,{factory,vendor:items})).json()
  }
  const row=(id:string,amount:number|null)=>({...basic,id,amount})
  await save('2027-01',[basic],[basic])
  await save('2027-02',[basic],[basic])
  const changed=await save('2027-02',
    [row('A',100),row('a',80),row('X',70),row('X',80),row('Y',100),row('Z',100),row('Z',100)],
    [row('a',20),row('A',180),row('X',200),row('W',190)])
  await save('2027-03',[basic],[basic])
  await save('2027-03',[row('A',null)],[row('A',null)])
  await save('2027-04',[row('A',0)],[row('A',0)])
  const factory=Array.from({length:10000},(_,i)=>row(String(i),0))
  const vendor=factory.map(r=>({...r,amount:999999999999}))
  vendor[0].amount--
  await save('2027-05',factory,vendor)
  await save('2028-02',[basic],[basic])
  const path='reconciliations/costs?through=2028-01-01'
  const result=await (await request(path,cookie)).json()
  assert.deepEqual(result.map(r=>[r.month,r.paired,r.higher,r.lower,r.factory,r.invoiced]),[
    ['2027-05-01',10000,'9999999999989999','0','0','9999999999989999'],
    ['2027-04-01',1,'0','0','0','0'],
    ['2027-03-01',0,null,null,null,null],
    ['2027-02-01',2,'80','60','180','200']
  ])
  assert.equal(result.at(-1).runId,changed.runId)
  assert.equal(result.at(-1).version,2)
  await request('reconciliations/costs',cookie,undefined,400)
  await request(path.replace('-01-01','-01-02'),cookie,undefined,400)
  await request('admin/companies/'+crypto.randomUUID()+'/costs?through=2028-01-01',admin,undefined,404)
})

const terms={code:'HD-01',startMonth:'2026-05-01',endMonth:'2026-07-01',
  regularRate:30000,otRate:45000,holidayRate:90000,nightRate:40000}
test('hợp đồng theo tháng, kiểm tra giá và thanh toán, bảo toàn lịch sử',async()=>{
  const id=(await post('companies',{name:'Pricing',accessUntil:'2099-12-31'})).tenantId
  const path='companies/'+id
  const u=await post(path+'/users',{phone,email:crypto.randomUUID()+'@example.invalid'})
  const s=await login(u.email,u.password,crypto.randomUUID())
  const v=(await post(path+'/vendors',{code:'P',name:'Vendor'})).vendorId
  const url='contracts/'+v
  const save='reconciliations?vendorId='+v+'&month=2026-07-01'
  const row={...basic,ot:2,holiday:1,night:3,amount:null}
  const input={factory:[row],vendor:[{...row,amount:560000,regularRate:31000,otRate:45000,nightRate:40000}]}
  await request(url,'',{terms},401)
  await request(url,cookie,{terms},404)
  await request('admin/'+path+'/'+url,s,{terms},403)
  await request(url,s,{terms:{...terms,otRate:-1}},400)
  await request(url,s,{terms:{...terms,endMonth:'2026-04-01'}},400)
  await request(url,s,{terms:{...terms,startMonth:'2026-05-02'}},400)
  const route='admin/'+path+'/'+url
  const first=await post(path+'/'+url,{terms})
  const contract=first.contractId
  assert.ok(contract)
  assert.equal((await (await request('reconciliations',cookie)).json()).contracts.some(c=>c.contractId===contract),false)
  await request(url,s,{terms:{...terms,startMonth:'2026-07-01',endMonth:'2026-12-01'}},409)
  const race=await Promise.all(['08','09'].map(m=>fetch(api+'/v1/'+url,{method:'POST',headers:{...headers(),Cookie:s},
    body:JSON.stringify({terms:{...terms,startMonth:'2026-'+m+'-01',endMonth:'2026-10-01'}})})))
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
  const plain={factory:[basic],vendor:[basic]}
  const old=await (await request(save.replace('07-01','04-01'),s,input)).json()
  assert.equal(old.summary.matched,1)
  assert.equal(old.summary.paired,0)
  assert.equal(old.review,null)
  await request(save,s,{...input,factory:[{...row,holiday:0.001}]},400)
  await request(save,s,{...input,vendor:[{...row,regularRate:-1}]},400)
  await request(save,s,{...input,factory:[{...row,night:11.01}]},400)
  const night={...basic,night:2,amount:320000,ot:0}
  const checked=await (await request(save,s,{factory:[night],vendor:[{...night,regularRate:30000,nightRate:5000}]})).json()
  assert.equal(checked.review.expected,'320000')
  assert.equal(checked.review.lines[0].delta,'0')
  assert.deepEqual(checked.review.lines[0].wrongRates,['Phụ cấp đêm'])
  const result=await (await request(save+'&expectedContractId='+contract,s,input)).json()
  const check=result.review
  assert.equal(check.expected,'540000')
  assert.equal(check.requested,'560000')
  assert.equal(check.higher,'20000')
  assert.equal(result.summary.paired,0)
  assert.deepEqual(check.lines,[{id:'001',expected:'540000',delta:'20000',wrongRates:['Thường'],missingRates:['Ngày lễ']}])
  const dup=await (await request(save,s,{...input,factory:[row,row]})).json()
  assert.equal(dup.review.expected,null)
  assert.equal(dup.review.lines.length,0)
  const revised={...terms,regularRate:30001}
  await request(url,s,{terms:{...terms,endMonth:'2026-11-01'},replaces:contract},409)
  assert.equal((await (await request(save,s,input)).json()).review.expected,'540000')
  const replacement=await (await request(url,s,{terms:revised,replaces:contract})).json()
  await request(save+'&expectedContractId='+contract,s,input,409)
  const half={...basic,hours:0.5,amount:15000}
  const latest=await (await request(save.replace('07-01','05-01'),s,{factory:[half],vendor:[half]})).json()
  assert.equal(latest.review.expected,'15001')
  assert.equal(latest.review.lower,'1')
  await request(route,admin,{replaces:replacement.contractId,archive:true})
  assert.equal((await (await request(save,s,plain)).json()).review,null)
  const detail='reconciliations/'+result.runId+'?includeContract=true'
  const saved=await (await request(detail,s)).json()
  assert.equal(saved.review.expected,check.expected)
  assert.deepEqual(saved.review.lines,check.lines)
  assert.equal(saved.rows[1].regularRate,31000)
  await request(detail,cookie,undefined,404)
  await post(path+'/access',{blocked:true})
  await request(url,s,{terms},401)
  const audit='admin/'+path+'/runs/'+result.runId+'?includeContract=true'
  await request(audit,admin,{reason:' '},400)
  assert.deepEqual((await (await request(audit,admin,{reason:'Kiểm tra giá'})).json()).review,saved.review)
})

test('phê duyệt tách người lập và người xác nhận khỏi người duyệt, khóa kỳ và chỉ trả đủ một lần',async()=>{
  const id=(await post('companies',{name:'Approval',plan:'Pro',accessUntil:'2099-12-31'})).tenantId
  const path='companies/'+id
  async function member(workRole:string){
    const user=await post(path+'/users',{phone,email:crypto.randomUUID()+'@example.invalid',workRole})
    const pass=crypto.randomUUID()
    const session=await login(user.email,user.password,pass)
    assert.equal((await (await request('auth/me',session)).json()).workRole,workRole)
    return {...user,pass,session}
  }
  await request('admin/'+path+'/users',admin,{phone,email:'x@example.invalid',workRole:'Admin'},400)
  const owner=await member('Owner'),maker=await member('Reconciler')
  const manager=await member('Manager'),book=await member('Accountant')
  const role='admin/users/'+maker.userId+'/work-role'
  await request(role,owner.session,{workRole:'Owner'},403)
  await request(role,admin,{workRole:'Guest'},400)
  const {vendorId}=await post(path+'/vendors',{code:'APR',name:'Supplier'})
  const url='reconciliations?vendorId='+vendorId+'&month=2026-06-01'
  const rows={factory:[{...basic,amount:240000}],vendor:[{...basic,amount:250000,regularRate:30000}]}
  for(const person of [manager,book]){
    await request(url,person.session,rows,403)
    await request('reconciliations/preview',person.session,rows,403)
  }
  await request('contracts/'+vendorId,maker.session,{terms},403)
  await request('contracts/'+vendorId,owner.session,{terms})
  const save=async()=> (await request(url,maker.session,rows)).json()
  const route=(r:any)=>'reconciliations/'+r.runId+'/approval'
  const info=async(p:string)=> (await request(p,owner.session)).json()
  const first=route(await save())
  const p=route(await save())
  const confirm={action:'confirm',from:'Pending',amount:'240000'}
  const explain={...confirm,note:'Đã kiểm tra giá đã ký'}
  const approve={action:'approve',from:'Confirmed'}
  const pay={action:'pay',from:'Approved',reference:'PC-12',expectedSequence:0}
  await request(first,maker.session,explain,409)
  assert.equal((await info(first)).latest,false)
  await request(p,'',undefined,401)
  await request(p,admin,undefined,403)
  await request(p,admin,explain,403)
  await request(p,cookie,undefined,404)
  await request(p,cookie,explain,404)
  const draft=await info(p)
  assert.equal(draft.basis.expected,'240000')
  assert.equal(draft.basis.requested,'250000')
  assert.equal(draft.events[0].actorId,maker.userId)
  await request(p,manager.session,confirm,403)
  await request(p,maker.session,confirm,400)
  for(const amount of ['0','-1','1e5','20.1','12345678901234567890123'])
    await request(p,maker.session,{...explain,amount},400)
  await request(p,owner.session,{...explain,actorId:manager.userId},400)
  await request(p,owner.session,explain)
  await request(p,owner.session,approve,403)
  await request(p,book.session,approve,403)
  await request(p,book.session,{...pay,from:'Confirmed'},409)
  assert.equal((await (await request(url,maker.session,rows,409)).json()).code,'period_locked')
  await request(p,manager.session,{from:'Confirmed',action:'return'},400)
  await request(p,manager.session,{from:'Confirmed',action:'return',note:'Sửa lại bảng kê'})
  await request(p,maker.session,{...explain,from:'Returned'},409)
  assert.equal((await info(p)).events.at(-1).state,'Returned')
  const next=await save()
  const current=route(next)
  assert.equal(next.version,3)
  await request(current,owner.session,{...explain,amount:'239999'})
  await request(role,admin,{workRole:'Manager'})
  await request('auth/me',maker.session,undefined,401)
  const promoted=await login(maker.email,maker.pass)
  for(const [session,prepared] of [[promoted,true],[owner.session,true],[manager.session,false]] as const){
    const catalog=await (await request('reconciliations',session)).json()
    assert.match(catalog.today,/^\d{4}-\d{2}-\d{2}$/)
    assert.equal(catalog.runs.find((r:any)=>r.runId===next.runId).preparedByMe,prepared)
  }
  await request(current,promoted,approve,403)
  await request(current,manager.session,{...approve,amount:'1'},400)
  await request(current,manager.session,{...approve,expectedSequence:0},400)
  await request(current,manager.session,approve)
  await request(url,owner.session,rows,409)
  await request(current,manager.session,{action:'return',from:'Approved',note:'Trả lại'},409)
  await request(current,manager.session,pay,403)
  await request(current,book.session,{...pay,reference:'   '},400)
  await request(current,book.session,{...pay,expectedSequence:-1},400)
  await request(current,book.session,{...pay,amount:'1'},400)
  const race=await Promise.all([1,2].map(()=>fetch(api+'/v1/'+current,{method:'POST',
    headers:{...headers(),Cookie:book.session},body:JSON.stringify(pay)})))
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
  await request(url,owner.session,rows,409)
  const events=(await info(current)).events
  assert.deepEqual(events.map((e:any)=>e.state),['Pending','Confirmed','Approved','Paid'])
  assert.deepEqual(events.map((e:any)=>e.amount),[null,'239999','239999','239999'])
  assert.equal(events.at(-1).reference,'PC-12')
  assert.equal(events[0].workRole,'Reconciler')
  const list=await (await request('admin/'+path+'/data',admin)).json()
  assert.equal(list.runs.find((r:any)=>r.runId===next.runId).state,'Paid')
  assert.ok(!JSON.stringify(list).includes('PC-12'))
  await post(path+'/access',{blocked:true})
  await request(current,book.session,undefined,401)
  const audit='admin/'+path+'/runs/'+next.runId+'?includeContract=true'
  await request(audit,admin,{reason:''},400)
  assert.deepEqual((await (await request(audit,admin,{reason:'Tra chứng từ'})).json()).events,events)
  const actions=(await (await request('admin',admin)).json()).events
  assert.ok(actions.some((e:any)=>e.targetId===maker.userId&&e.action==='Đổi vai trò'))
  assert.ok(actions.some((e:any)=>e.targetId===next.runId&&e.reason==='Tra chứng từ'))
})

test('quản lý công nợ nhà thầu, hạn thanh toán, quá hạn, thanh toán từng phần và nhật ký admin',async t=>{
  const id=(await post('companies',{name:'Payables Co',plan:'Pro',accessUntil:'2099-12-31'})).tenantId
  const path='companies/'+id
  async function member(workRole:string){
    const u=await post(path+'/users',{phone,email:crypto.randomUUID()+'@example.invalid',workRole})
    const pass=crypto.randomUUID()
    const session=await login(u.email,u.password,pass)
    return {...u,pass,session}
  }
  const owner=await member('Owner'),maker=await member('Reconciler')
  const manager=await member('Manager'),book=await member('Accountant')
  const {vendorId}=await post(path+'/vendors',{code:'PAY1',name:'Nhà thầu Công Nợ'})
  const saveRun=async(month:string,amount:string,dueDate?:string)=>{
    const rows={factory:[{...basic,amount:240000}],vendor:[{...basic,amount:240000}]}
    const r=await (await request('reconciliations?vendorId='+vendorId+'&month='+month,maker.session,rows)).json()
    const route='reconciliations/'+r.runId+'/approval'
    await request(route,maker.session,{action:'confirm',from:'Pending',amount,note:'Chốt công nợ thử nghiệm'})
    await request(route,manager.session,{action:'approve',from:'Confirmed',dueDate})
    return r.runId as string
  }

  await request('payables','',undefined,401)
  await request('payables',admin,undefined,403)
  await request('admin/'+path+'/payables',owner.session,undefined,403)
  assert.deepEqual((await (await request('payables',owner.session)).json()).items,[])

  // Reject dueDate on non-approve action or invalid year.
  const draft=await (await request('reconciliations?vendorId='+vendorId+'&month=2026-04-01',maker.session,
    {factory:[basic],vendor:[basic]})).json()
  await request('reconciliations/'+draft.runId+'/approval',maker.session,
    {action:'confirm',from:'Pending',amount:'120000',note:'Chốt thử',dueDate:'2026-05-01'},400)
  await request('reconciliations/'+draft.runId+'/approval',maker.session,
    {action:'confirm',from:'Pending',amount:'120000',note:'Chốt thử'})
  await request('reconciliations/'+draft.runId+'/approval',manager.session,
    {action:'approve',from:'Confirmed',dueDate:'1999-12-31'},400)

  // Period 1: overdue payable paid in 3 tranches with race-condition check.
  const run1=await saveRun('2026-05-01','240000','2026-05-20')
  // Period 2: large BigInt payable (> MAX_SAFE_INTEGER), no due date initially, then updated.
  const run2=await saveRun('2026-06-01','9007199254740993')

  // Cross-tenant isolation.
  await request('payables/'+run1,cookie,undefined,404)
  await request('payables/'+run1+'/due-date',cookie,{dueDate:'2026-06-30'},404)
  await request('payables/'+run1+'/payments',cookie,{amount:'100',reference:'X',expectedSequence:0},404)

  // Due-date permissions and validation.
  await request('payables/'+run2+'/due-date',maker.session,{dueDate:'2027-02-15'},403)
  await request('payables/'+run2+'/due-date',manager.session,{dueDate:'1990-01-01'},400)
  await request('payables/'+run2+'/due-date',manager.session,{dueDate:'2027-02-15',extra:1},400)
  await request('payables/'+run2+'/due-date',manager.session,{dueDate:'2027-02-15',note:'Gia hạn theo phụ lục'})

  // Payment permissions and validation.
  await request('payables/'+run1+'/payments',maker.session,{amount:'100000',reference:'UNC-1',expectedSequence:0},403)
  await request('payables/'+run1+'/payments',manager.session,{amount:'100000',reference:'UNC-1',expectedSequence:0},403)
  await request('payables/'+run1+'/payments',book.session,{amount:'0',reference:'UNC-1',expectedSequence:0},400)
  await request('payables/'+run1+'/payments',book.session,{amount:'240001',reference:'UNC-1',expectedSequence:0},400)
  await request('payables/'+run1+'/payments',book.session,{amount:'100000',reference:'  ',expectedSequence:0},400)
  await request('payables/'+run1+'/payments',book.session,{amount:'100000',reference:'UNC-1'},400)

  const reviewPath='reconciliations/'+run1+'/approval'
  const before=await (await request(reviewPath,owner.session)).json()
  const tomorrow=new Date(Date.parse(before.today+'T00:00:00Z')+86400000).toISOString().slice(0,10)
  await request('payables/'+run1+'/due-date',manager.session,{dueDate:tomorrow})
  const future=await request('payables/'+run1+'/payments',book.session,
    {amount:'240000',reference:'UNC-001',paidDate:tomorrow,expectedSequence:0},400)
  assert.equal((await future.json()).code,'future_paid_date')

  // Tranche 1 (partial).
  const t1=await (await request('payables/'+run1+'/payments',book.session,
    {amount:'100000',paidDate:'2026-05-15',reference:'UNC-001',note:'Đợt 1',expectedSequence:0})).json()
  assert.deepEqual([t1.sequence,t1.paidAmount,t1.remainingAmount,t1.status,t1.state],[1,'100000','140000','Partial','Approved'])

  await t.test('hai màn hình chặn trùng chứng từ và tất toán từ số dư cũ',async()=>{
    const pay={action:'pay',from:'Approved',reference:'UNC-NEW'}
    assert.equal(before.payable.remainingAmount,'240000')
    for(const input of [pay,{...pay,expectedSequence:before.payable.paymentCount}]){
      const stale=await request(reviewPath,owner.session,input,409)
      assert.deepEqual(await stale.json(),{code:'stale_sequence',currentSequence:1})
    }
    const dup=await request('payables/'+run1+'/payments',book.session,
      {amount:'100000',paidDate:'2026-05-15',reference:'UNC-001',expectedSequence:1},409)
    assert.equal((await dup.json()).code,'duplicate_reference')
    const duplicateFull=await request(reviewPath,owner.session,
      {...pay,reference:'  unc-001 ',expectedSequence:1},409)
    assert.equal((await duplicateFull.json()).code,'duplicate_reference')
    const after=await (await request(reviewPath,owner.session)).json()
    assert.deepEqual(after.events,before.events)
    assert.equal(after.payments.length,1)
    assert.equal(after.payable.remainingAmount,'140000')
    assert.equal(after.payable.dueDate,tomorrow)
  })

  // Simultaneous partial payment race with same expectedSequence=1 must accept only one.
  const race=await Promise.all([1,2].map(i=>fetch(api+'/v1/payables/'+run1+'/payments',{
    method:'POST',headers:{...headers(),Cookie:book.session},
    body:JSON.stringify({amount:'70000',paidDate:'2026-05-18',reference:'UNC-RACE-'+i,expectedSequence:1})
  })))
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
  const afterRace=await (await request('payables/'+run1,owner.session)).json()
  assert.equal(afterRace.payments.length,2)
  assert.equal(afterRace.item.paidAmount,'170000')
  assert.equal(afterRace.item.remainingAmount,'70000')
  assert.equal(afterRace.item.status,'Partial')

  // A reference from any previous tranche of this payable is still in use.
  const oldRef=await request('payables/'+run1+'/payments',owner.session,
    {amount:'1',reference:'  unc-001 ',expectedSequence:2},409)
  assert.equal((await oldRef.json()).code,'duplicate_reference')

  // Final tranche settles run1 and transitions ApprovalEvents to Paid.
  const t3=await (await request('payables/'+run1+'/payments',owner.session,
    {amount:'70000',paidDate:'2026-05-22',reference:'UNC-FINAL',note:'Tất toán',expectedSequence:2})).json()
  assert.deepEqual([t3.sequence,t3.paidAmount,t3.remainingAmount,t3.status,t3.state],[3,'240000','0','Paid','Paid'])

  // Settled payable rejects further due-date changes or payments.
  await request('payables/'+run1+'/due-date',owner.session,{dueDate:'2027-01-01'},409)
  await request('payables/'+run1+'/payments',book.session,{amount:'1',reference:'EXTRA',expectedSequence:3},409)
  await request('reconciliations/'+run1+'/approval',book.session,{action:'pay',from:'Approved',reference:'DUP'},409)
  const approvalInfo=await (await request('reconciliations/'+run1+'/approval',owner.session)).json()
  assert.equal(approvalInfo.events.at(-1).state,'Paid')
  assert.equal(approvalInfo.payments.length,3)

  // Period 2: partial payment via Payables API + settle remaining via ApprovalsController pay.
  await request('payables/'+run2+'/payments',book.session,
    {amount:'4000000000000000',paidDate:'2026-06-10',reference:'BIG-1',expectedSequence:0})
  // A different payable may use the same reference. Settle using the refreshed payment count.
  const refreshed=await (await request('reconciliations/'+run2+'/approval',book.session)).json()
  await request('reconciliations/'+run2+'/approval',book.session,
    {action:'pay',from:'Approved',reference:'UNC-001',expectedSequence:refreshed.payable.paymentCount})
  const bigDetail=await (await request('payables/'+run2,owner.session)).json()
  assert.equal(bigDetail.item.status,'Paid')
  assert.equal(bigDetail.item.paidAmount,'9007199254740993')
  assert.equal(bigDetail.item.remainingAmount,'0')
  assert.deepEqual(bigDetail.payments.map((p:any)=>[p.sequence,p.amount,p.reference]),[
    [1,'4000000000000000','BIG-1'],
    [2,'5007199254740993','UNC-001']
  ])

  // Export ledger for customer.
  const ledger=await (await request('payables?includePayments=true',maker.session)).json()
  assert.equal(ledger.items.length,2)
  assert.equal(ledger.payments.length,5)

  // Admin summary privacy + audited detail/export (even when company is blocked).
  await post(path+'/access',{blocked:true})
  await request('payables',owner.session,undefined,401)
  const adminSummary=await (await request('admin/'+path+'/payables',admin)).json()
  assert.equal(adminSummary.items.length,2)
  const summaryText=JSON.stringify(adminSummary)
  assert.ok(!summaryText.includes('UNC-001'))
  assert.ok(!summaryText.includes('BIG-1'))
  assert.ok(!summaryText.includes('Gia hạn theo phụ lục'))

  await request('admin/'+path+'/payables/'+run1,admin,{reason:'ngắn'},400)
  const adminDetail=await (await request('admin/'+path+'/payables/'+run1,admin,{reason:'Đối chiếu chứng từ công nợ'})).json()
  assert.equal(adminDetail.payments.length,3)
  assert.equal(adminDetail.payments[0].reference,'UNC-001')

  await request('admin/'+path+'/payables/export',admin,{reason:' '},400)
  const adminExport=await (await request('admin/'+path+'/payables/export',admin,{reason:'Xuất kiểm tra hỗ trợ khách'})).json()
  assert.equal(adminExport.items.length,2)
  assert.equal(adminExport.payments.length,5)

  const adminEvents=(await (await request('admin',admin)).json()).events
  assert.ok(adminEvents.some((e:any)=>e.targetId===run1&&e.action==='Xem chi tiết công nợ'))
  assert.ok(adminEvents.some((e:any)=>e.tenantId===id&&e.action==='Yêu cầu xuất báo cáo công nợ'))

  // Verify retention purge cascades cleanly through VendorPayables and VendorPayments.
  await post(path+'/access',{accessUntil:'2020-01-01'})
  const dash=await (await request('admin',admin)).json()
  const comp=dash.companies.find((c:any)=>c.tenantId===id)
  execFileSync('psql',['-X','-w','-h','127.0.0.1','-p','55432','-U','vendorcheck_owner','-d',process.env.VC_TEST_DATABASE!,'-v','ON_ERROR_STOP=1'],
    {input:`BEGIN; SET LOCAL vendorcheck.tenant_id='${id}'; UPDATE "Tenants" SET "PurgeAfter"='2020-04-01' WHERE "TenantId"='${id}'; COMMIT;`})
  const sent=await (await request('admin/'+path+'/purge-otp',admin,{confirmation:'Payables Co',channel:'email',revision:comp.revision},202)).json()
  const msg=delivery.messages.at(-1)!
  await request('admin/'+path+'/purge',admin,{confirmation:'Payables Co',revision:comp.revision,challengeId:sent.challengeId,code:msg.code})
  await request('admin/'+path+'/payables',admin,undefined,404)
})

test('Trial hai người, gợi ý theo hợp đồng, thiếu căn cứ và tranh chấp khi nộp lại',async()=>{
  const id=(await post('companies',{name:'Two owners',accessUntil:'2099-12-31'})).tenantId
  const path='companies/'+id
  const seats=[]
  for(let i=0;i<2;i++){
    const u=await post(path+'/users',{phone,email:crypto.randomUUID()+'@example.invalid'})
    seats.push(await login(u.email,u.password,crypto.randomUUID()))
  }
  const [a,b]=seats
  const {vendorId}=await post(path+'/vendors',{code:'A',name:'Vendor'})
  await request('contracts/'+vendorId,a,{terms})
  const data={factory:[{...basic,amount:240000}],vendor:[{...basic,amount:240000,regularRate:30000}]}
  const url='reconciliations?vendorId='+vendorId+'&month=2026-06-01'
  const save=async(at:string,rows=data)=>'reconciliations/'+(await (await request(at,a,rows)).json()).runId+'/approval'
  const confirm={from:'Pending',action:'confirm',amount:'240000'}
  // A pre-migration version has rows but no trustworthy creator. It must remain read-only.
  const legacy=crypto.randomUUID()
  const fixture=process.env.VC_TEST_DATABASE!
  assert.match(fixture,/^vendorcheck_test_[a-f0-9]{32}$/)
  for(const key of [id,vendorId])assert.match(key,/^[a-f0-9-]{36}$/)
  execFileSync('psql',['-X','-w','-h','127.0.0.1','-p','55432','-U','vendorcheck_owner','-d',fixture,'-v','ON_ERROR_STOP=1'],
    {input:`BEGIN; SET LOCAL vendorcheck.tenant_id='${id}';
      INSERT INTO "ReconciliationRuns" ("TenantId","RunId","VendorId","Month","Matched","Changed","MissingFactory","MissingVendor","Duplicate","Paired")
      VALUES ('${id}','${legacy}','${vendorId}','2026-06-01',1,0,0,0,0,0);
      INSERT INTO "ReconciliationRows" ("TenantId","RunId","Source","RowNumber","WorkerCode","Hours","Ot")
      VALUES ('${id}','${legacy}','factory',2,'001',8,0),('${id}','${legacy}','vendor',2,'001',8,0);
      COMMIT;`})
  const old='reconciliations/'+legacy
  assert.equal((await (await request(old,b)).json()).length,2)
  assert.deepEqual((await (await request(old+'/approval',b)).json()).events,[])
  assert.equal((await (await request('reconciliations',b)).json()).runs[0].state,'Legacy')
  await request(old+'/approval',b,{...confirm,note:'Không thể xác nhận'},409)
  const returned=await save(url)
  await request(returned,b,{action:'return',from:'Pending',note:'Thiếu chứng từ'})
  await request(returned,a,confirm,409)
  for(const p of [await save(url.replace('06-01','12-01')),await save(url,{...data,vendor:[...data.vendor,...data.vendor]})]){
    const {basis}=await (await request(p,a)).json()
    assert.equal(basis.expected,null)
    assert.ok(basis.warnings.length)
    await request(p,a,confirm,400)
    await request(p,a,{...confirm,note:'Theo biên bản điều chỉnh',amount:'9007199254740993'})
    assert.equal((await (await request(p,a)).json()).events.at(-1).amount,'9007199254740993')
    await request(p,b,{from:'Confirmed',action:'return',note:'Kiểm tra lại'})
  }
  const p=await save(url)
  const basis=(await (await request(p,a)).json()).basis
  assert.equal(basis.expected,'240000')
  assert.deepEqual(basis.warnings,[])
  await request(p,a,{...confirm,amount:'239000'},400)
  const race=await Promise.all([[p,confirm],[url,data]].map(([path,body])=>fetch(api+'/v1/'+path,
    {method:'POST',headers:{...headers(),Cookie:a},body:JSON.stringify(body)})))
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
  const latest=race[0].ok?p:'reconciliations/'+(await race[1].json()).runId+'/approval'
  if(latest!==p)await request(latest,a,confirm)
  await request(latest,a,{from:'Confirmed',action:'approve'},403)
  await request(latest,b,{from:'Confirmed',action:'approve'})
  await request(latest,a,{from:'Approved',action:'pay',reference:'CT-01'})
  assert.equal((await (await request(latest,b)).json()).events.at(-1).state,'Paid')
})

test('giới hạn áp dụng khi tạo và kích hoạt lại, hạ gói giữ dữ liệu',async()=>{
  const id=(await post('companies',{name:'Quota',accessUntil:'2099-12-31',plan:'Trial'})).tenantId
  const path='companies/'+id
  const add=(i:number)=>({phone,email:crypto.randomUUID()+i+'@example.invalid'})
  const first=await post(path+'/users',add(0))
  const attempts=await Promise.all([1,2].map(i=>fetch(api+'/v1/admin/'+path+'/users',{
    method:'POST',headers:{...headers(),Cookie:admin},body:JSON.stringify(add(i))})))
  assert.deepEqual(attempts.map(r=>r.status).sort(),[200,422])
  await post('users/'+first.userId+'/block')
  await post(path+'/users',add(3))
  await request('admin/users/'+first.userId+'/unblock',admin,{},422)
  for(let i=0;i<3;i++)await post(path+'/vendors',{code:'V'+i,name:'Vendor'})
  await request('admin/'+path+'/vendors',admin,{code:'V4',name:'Vendor'},422)
  await post(path+'/access',{plan:'Basic'})
  await post('users/'+first.userId+'/unblock')
  await post(path+'/vendors',{code:'V4',name:'Vendor'})
  await post(path+'/access',{plan:'Trial'})
  assert.equal((await (await request('admin/'+path+'/data',admin)).json()).vendors.length,4)
  await request('admin/'+path+'/access',admin,{plan:'unknown'},400)
  await post(path+'/access',{plan:'Pro'})
  await post(path+'/vendors',{code:'V5',name:'Vendor'})
})

test('chờ đủ 90 ngày, xác nhận tên và mã mới, xóa đúng một doanh nghiệp',async()=>{
  const id=(await post('companies',{name:'Retention',accessUntil:'2099-12-31'})).tenantId
  assert.ok(/^[a-f0-9-]{36}$/.test(id))
  const path='companies/'+id
  const user=await post(path+'/users',{phone,email:crypto.randomUUID()+'@example.invalid'})
  const session=await login(user.email,user.password,crypto.randomUUID())
  const v=await post(path+'/vendors',{code:'TEMP',name:'Vendor'})
  await request('contracts/'+v.vendorId,session,{terms:{...terms,endMonth:'2026-12-01'}})
  await request('reconciliations?vendorId='+v.vendorId+'&month=2026-12-01',session,{factory:[basic],vendor:[basic]})
  await post(path+'/access',{accessUntil:'2020-01-01'})
  const dashboard=await (await request('admin',admin)).json()
  const company=dashboard.companies.find((c:any)=>c.tenantId===id)
  assert.equal((Date.parse(company.purgeAfter)-Date.parse(dashboard.today))/86400000,90)
  const input={confirmation:'Retention',channel:'email',revision:company.revision}
  const route='admin/'+path+'/purge'
  await request(route+'-otp',admin,input,409)
  await request(route+'-otp',session,input,401)
  // Advance only the retention fixture in the isolated test database.
  execFileSync('psql',['-X','-w','-h','127.0.0.1','-p','55432','-U','vendorcheck_owner','-d',process.env.VC_TEST_DATABASE!,'-v','ON_ERROR_STOP=1'],
    {input:`BEGIN; SET LOCAL vendorcheck.tenant_id='${id}'; UPDATE "Tenants" SET "PurgeAfter"='2020-04-01' WHERE "TenantId"='${id}'; COMMIT;`})
  await request(route+'-otp',admin,{...input,confirmation:'Other'},409)
  const sent=await (await request(route+'-otp',admin,input,202)).json()
  const message=delivery.messages.at(-1)!
  assert.ok(message.purge)
  assert.equal(message.to,'admin@example.invalid')
  const confirmation={confirmation:input.confirmation,revision:input.revision,
    challengeId:sent.challengeId,code:message.code}
  await request('auth/login','',{email:adminEmail,password:adminPassword,...confirmation},401)
  await request(route,admin,{...confirmation,code:'abc123'},403)
  await request(route,admin,confirmation)
  await request('admin/'+path+'/data',admin,undefined,404)
  const after=await (await request('admin',admin)).json()
  assert.ok(after.events.some((e:any)=>e.tenantId===id && e.action.startsWith('Duyệt xóa')))
  assert.ok(!after.users.some((u:any)=>u.tenantId===id))
  await request('reconciliations',cookie)
})

test('từ chối mã cũ, khóa, đổi số, giới hạn lần nhập và lỗi gửi',async()=>{
  const id=(await post('companies',{name:'OTP',accessUntil:'2099-12-31',plan:'Pro'})).tenantId
  const newUser=(phone='0901234567')=>post('companies/'+id+'/users',{phone,email:crypto.randomUUID()+'@example.invalid'})
  const client=await newUser()
  const body={email:client.email,password:client.password,newPassword:crypto.randomUUID()}
  const first=await sendOtp(body)
  await request('admin/users/'+client.userId+'/phone',cookie,{phone},403)
  await request('admin/users/'+client.userId+'/phone',admin,{phone:'x'},400)
  await post('users/'+client.userId+'/phone',{phone:'0911111111'})
  await request('auth/login','',{...body,...first},401)
  const state=await (await request('admin',admin)).json()
  assert.equal(state.users.find(u=>u.userId===client.userId).phone,'+84911111111')
  assert.ok(state.events.some(e=>e.targetId===client.userId && e.action.includes('OTP') && !e.reason))
  const other=await newUser()
  const otherBody={email:other.email,password:other.password,newPassword:crypto.randomUUID()}
  const answer=await sendOtp(otherBody)
  await request('auth/login','',{...body,...answer},401)
  for(let i=0;i<5;i++)await request('auth/login','',{...otherBody,...answer,code:'xxxxx0'},401)
  await request('auth/login','',{...otherBody,...answer},401)
  const fail=await newUser('+12025550199')
  const rejected=await request('auth/login','',{email:fail.email,password:fail.password,newPassword:crypto.randomUUID(),channel:'sms'},502)
  assert.equal(rejected.headers.has('set-cookie'),false)
  const blocked=await newUser()
  const data={email:blocked.email,password:blocked.password,newPassword:crypto.randomUUID()}
  const issued=await sendOtp(data)
  await post('users/'+blocked.userId+'/block')
  await request('auth/login','',{...data,...issued},403)
  await post('users/'+blocked.userId+'/unblock')
  await request('auth/login','',{...data,...issued},401)
})

test('chặn đối soát khi chưa đăng nhập và POST từ nguồn khác',async()=>{
  const url=api+'/v1/reconciliations/preview'
  const request=(h:Record<string,string>)=>fetch(url,{method:'POST',headers:h,body:'{}'})
  assert.equal((await request({...headers(),Cookie:''})).status,401)
  assert.equal((await request({...headers(),Cookie:cookie+'invalid'})).status,401)
  assert.equal((await request({...headers(),Origin:'http://127.0.0.1:5197'})).status,403)
  assert.equal((await request({Cookie:cookie})).status,403)
})

const basic={id:'001',hours:8,ot:0,amount:120000}
async function preview(factory:unknown, vendor:unknown, expected=200) {
  const response=await fetch(api+'/v1/reconciliations/preview',{
    method:'POST', headers:headers(),
    body:JSON.stringify({factory,vendor}), signal:AbortSignal.timeout(10000)
  })
  const result=await response.json()
  assert.equal(response.status,expected,JSON.stringify(result))
  return result
}

test('health trả đúng tên ứng dụng',async()=>{
  const response=await fetch(api+'/health',{signal:AbortSignal.timeout(3000)})
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),{service:'VendorCheck',status:'ok'})
})

test('mẫu 7 mã khớp với tổng tiền và phân loại của trình duyệt',async()=>{
  const [a,b]=samples.map(sheet=>entries(sheet,suggest(sheet)))
  const data=await preview(a,b)
  assert.deepEqual(data,{matched:2,changed:2,missingFactory:1,missingVendor:1,duplicate:1,
    paired:4,higher:'150000',lower:'180000',net:'-30000'})
  const stats=summarize(compare(a,b))
  assert.deepEqual([data.matched,data.changed,data.missingFactory,data.missingVendor,data.duplicate],stats.counts)
  assert.equal(BigInt(data.net),stats.net)
})

test('phân biệt hoa thường và số 0 đầu, ưu tiên mã trùng, bỏ qua cột tiền', async()=>{
  const row=(id:string,ot=0)=>({...basic,id,ot,amount:null})
  const data=await preview([row(' A '),row('a'),row('001'),row('x'),row('x')],[row('A',1.25),row('1')])
  assert.deepEqual(data,{matched:0,changed:1,missingFactory:1,missingVendor:2,duplicate:1,
    paired:0,higher:null,lower:null,net:null})
})

test('báo 400 với bảng, mã, giờ và tiền sai',async()=>{
  for(const rows of [null,[],[null],[{}],[{...basic,id:' '}],[{...basic,hours:1.111}],
    [{...basic,ot:-1}],[{...basic,amount:1.2}],[{...basic,amount:null}],
    [{...basic,amount:1000000000000}],Array(10001).fill(basic)]) {
    await preview([basic],rows,400)
  }
})

test('10.000 cặp và tổng tiền vượt số nguyên an toàn của JS',async()=>{
  const factory=Array.from({length:10000},(_,i)=>({...basic,id:String(i),amount:0}))
  const vendor=factory.map(row=>({...row,amount:999999999999}))
  vendor[0].amount--
  const data=await preview(factory,vendor)
  assert.equal(data.paired,10000)
  assert.equal(data.net,'9999999999989999')
})

test('kiểm tra hợp đồng JSON và thông tin lỗi theo nguồn',async()=>{
  const invalid=await preview([basic],[basic,{...basic,ot:-1}],400)
  assert.match(invalid.errors.vendor[0],/Dòng dữ liệu 2/)
  const empty=await preview([], [basic],400)
  assert.match(empty.detail,/10\.000/)
  for (const json of ['{"id":"X","hours":"8","ot":0,"amount":0}',
    '{"id":"X","hours":8,"hours":9,"ot":0,"amount":0}']){
    const response=await fetch(api+'/v1/reconciliations/preview',{
      method:'POST',headers:headers(),
      body:'{"factory":['+json+'],"vendor":['+JSON.stringify(basic)+']}',
      signal:AbortSignal.timeout(3000)
    })
    assert.equal(response.status,400)
  }
})

test('khôi phục mật khẩu admin qua CLI thu hồi phiên cũ, ép đổi mật khẩu và ghi nhật ký',async()=>{
  assert.throws(()=>execFileSync('dotnet',['backend/bin/Release/net10.0/VendorCheck.Api.dll','--reset-admin'],{input:'short\n',stdio:'pipe'}))
  const recovery=crypto.randomUUID()
  execFileSync('dotnet',['backend/bin/Release/net10.0/VendorCheck.Api.dll','--reset-admin'],{input:recovery+'\n',stdio:'pipe'})
  // Active admin session is immediately revoked, old password rejected, temporary password requires rotation + OTP.
  await request('admin',admin,undefined,401)
  await login(adminEmail,adminPassword,undefined,401)
  await login(adminEmail,recovery,undefined,428)
  const rotated=crypto.randomUUID()
  admin=await login(adminEmail,recovery,rotated,200,'sms')
  const state=await (await request('admin',admin)).json()
  assert.ok(state.events.some((e:any)=>e.action==='Khôi phục mật khẩu quản trị' && e.reason==='CLI khôi phục quản trị'))
})

test('ghi cả hai nguồn trong một giao dịch, giữ số dòng, tiền trống, số lẻ và các đơn giá',async()=>{
  const {tenantId}=await post('companies',{name:'Batch',accessUntil:'2099-12-31'})
  const path='companies/'+tenantId
  const {vendorId}=await post(path+'/vendors',{code:'BATCH',name:'Test'})
  const owner=await post(path+'/users',{phone,email:crypto.randomUUID()+'@example.invalid'})
  const session=await login(owner.email,owner.password,crypto.randomUUID())
  const save='reconciliations?vendorId='+vendorId+'&month=2026-08-01&expectedLatestRunId=00000000-0000-0000-0000-000000000000'
  const code="NV O'Nguyễn 01"
  const factory=[
    {id:'  '+code+' ',row:10001,hours:7.75,ot:1.25,holiday:2,night:3.5,amount:null},
    {id:code,row:6,hours:0,ot:0,amount:null}
  ]
  const vendor=[
    {id:code,row:6,hours:4.5,ot:0.25,holiday:1.25,night:0.5,amount:999999999999,
      regularRate:30500,otRate:45750,holidayRate:999999999999,nightRate:0},
    {id:'NV02',row:8,hours:8,ot:1,amount:0,otRate:12345}
  ]
  // The disposable API fixture rejects this marker at the database, after saving the run and Pending event.
  await request(save,session,{factory,vendor:[vendor[0],{...vendor[1],id:'__VC_TEST_REJECT_ROW__'}]},500)
  assert.equal((await (await request('reconciliations',session)).json()).runs.length,0)
  const saved=await (await request(save,session,{factory,vendor})).json()
  assert.equal(saved.version,1)
  const detail=await (await request('reconciliations/'+saved.runId+'?includeContract=true',session)).json()
  assert.deepEqual(detail.events.map((e:any)=>e.state),['Pending'])
  assert.equal(detail.rows.length,4)
  assert.ok(detail.rows.every((r:any)=>r.tenantId===tenantId&&r.runId===saved.runId))
  assert.deepEqual(detail.rows.map((r:any)=>[r.source,r.rowNumber,r.workerCode,r.hours,r.ot,r.holiday,r.night,
    r.amount,r.regularRate,r.otRate,r.holidayRate,r.nightRate]),[
    ['factory',6,code,0,0,0,0,null,null,null,null,null],
    ['factory',10001,code,7.75,1.25,2,3.5,null,null,null,null,null],
    ['vendor',6,code,4.5,0.25,1.25,0.5,999999999999,30500,45750,999999999999,0],
    ['vendor',8,'NV02',8,1,0,0,0,null,12345,null,null]
  ])
})

test('lưu 10.000 cặp mã dài nén gzip thành công và chặn nén lỗi hoặc vượt 10 MB bằng 400/413',async()=>{
  const gzVendor=(await post(companyPath()+'/vendors',{code:'VGZ',name:'Gzip Vendor'})).vendorId
  const pad='K'.repeat(118)
  const factory=Array.from({length:10000},(_,i)=>({
    id:`NV${String(i).padStart(6,'0')}${pad}`,hours:160,ot:8,holiday:8,night:4,amount:7000000,row:i+2
  }))
  const vendorRows=factory.map(r=>({...r,regularRate:30000,otRate:45000,holidayRate:90000,nightRate:10000}))
  const rawJson=JSON.stringify({factory,vendor:vendorRows})
  assert.ok(Buffer.byteLength(rawJson)>4_500_000,'Raw payload should exceed 4.5MB cloud limit')
  const gz=gzipSync(rawJson)
  assert.ok(gz.byteLength<500_000,'Gzipped payload should fit well below 4.5MB')

  const saveUrl=api+'/v1/reconciliations?vendorId='+gzVendor+'&month=2026-08-01'
  const ok=await fetch(saveUrl,{
    method:'POST',
    headers:{...headers(),Cookie:cookie,'Content-Encoding':'gzip'},
    body:gz,
    signal:AbortSignal.timeout(30000)
  })
  assert.equal(ok.status,200,'Gzipped 10,000-row save should succeed')
  const saved=await ok.json()
  assert.equal(saved.summary.paired,10000)
  const stored=await (await request('reconciliations/'+saved.runId,cookie)).json()
  assert.equal(stored.length,20000)
  for(const [index,r] of stored.entries()){
    const i=index%10000
    assert.equal(r.source,index<10000?'factory':'vendor')
    assert.equal(r.rowNumber,i+2)
    assert.equal(r.workerCode,factory[i].id)
    assert.equal(r.amount,factory[i].amount)
    assert.equal(r.holidayRate,index<10000?null:90000)
  }

  // Corrupt gzip body returns 400, never 500
  const badGz=await fetch(api+'/v1/reconciliations/preview',{
    method:'POST',
    headers:{...headers(),Cookie:cookie,'Content-Encoding':'gzip'},
    body:Buffer.from('not-a-valid-gzip-payload'),
    signal:AbortSignal.timeout(10000)
  })
  assert.equal(badGz.status,400)

  // Decompressed payload > 10 MB (gzip bomb guard) returns 413, never 500
  const bomb=gzipSync(Buffer.alloc(10_500_000, 0x20))
  assert.ok(bomb.byteLength<50_000)
  const tooLarge=await fetch(api+'/v1/reconciliations/preview',{
    method:'POST',
    headers:{...headers(),Cookie:cookie,'Content-Encoding':'gzip'},
    body:bomb,
    signal:AbortSignal.timeout(10000)
  })
  assert.equal(tooLarge.status,413)
})

test('đảo giao dịch thanh toán ghi sai: tách quyền duyệt, mở lại kỳ đã tất toán, tái sử dụng chứng từ và nhật ký admin',async()=>{
  const tid=(await post('companies',{name:'Reversal Co',plan:'Basic',accessUntil:'2099-12-31'})).tenantId
  const vid=(await post('companies/'+tid+'/vendors',{code:'VREV',name:'Nhà thầu Đảo'})).vendorId
  const mk=async(role:string)=>{
    const u=await post('companies/'+tid+'/users',{email:role.toLowerCase()+crypto.randomUUID()+'@example.invalid',phone,workRole:role})
    return {id:u.userId,email:u.email,session:await login(u.email,u.password,crypto.randomUUID())}
  }
  const own=await mk('Owner')
  const rec=await mk('Reconciler')
  const mgr=await mk('Manager')
  const acc=await mk('Accountant')

  const saved=await (await request('reconciliations?vendorId='+vid+'&month=2026-12-01',rec.session,
    {factory:[{...basic,row:2,amount:570000}],vendor:[{...basic,row:2,amount:570000}]})).json()
  await request('reconciliations/'+saved.runId+'/approval',rec.session,{action:'confirm',from:'Pending',amount:'570000',note:'Chốt số tiền 570.000đ'})
  await request('reconciliations/'+saved.runId+'/approval',own.session,{action:'approve',from:'Confirmed',dueDate:'2026-12-30'})

  // Accountant settles 570,000 in two tranches: #1 250,000 (mistyped) UNC-001, #2 320,000 UNC-002 -> Paid!
  await request('payables/'+saved.runId+'/payments',acc.session,{amount:'250000',reference:'UNC-001',expectedSequence:0,paidDate:'2026-12-10'})
  const settled=await (await request('payables/'+saved.runId+'/payments',acc.session,{amount:'320000',reference:'UNC-002',expectedSequence:1,paidDate:'2026-12-11'})).json()
  assert.equal(settled.state,'Paid')
  assert.equal(settled.status,'Paid')

  // Validation: Reconciler/Manager cannot request reversal; short reason rejected
  await request('payables/'+saved.runId+'/reversals',rec.session,{targetSequence:1,reason:'Lý do hợp lệ đủ dài'},403)
  await request('payables/'+saved.runId+'/reversals',mgr.session,{targetSequence:1,reason:'Lý do hợp lệ đủ dài'},403)
  await request('payables/'+saved.runId+'/reversals',acc.session,{targetSequence:1,reason:'ngắn'},400)
  await request('payables/'+saved.runId+'/reversals',acc.session,{targetSequence:1,reason:'abc😀'},400)
  await request('payables/'+saved.runId+'/reversals',cookie,{targetSequence:1,reason:'Kiểm tra khác doanh nghiệp'},404)

  // Accountant requests reversal #1 -> Manager rejects -> Accountant requests again & cancels own request
  const r1=await (await request('payables/'+saved.runId+'/reversals',acc.session,{targetSequence:1,reason:'Ghi nhầm 250.000đ thay vì 200.000đ'})).json()
  assert.equal(r1.status,'Pending')
  const onHome=async()=> (await (await request('reconciliations',mgr.session)).json()).runs
    .find((r:any)=>r.runId===saved.runId)
  assert.equal((await onHome()).hasPendingReversal,true)
  await request('payables/'+saved.runId+'/reversals',own.session,{targetSequence:2,reason:'Thử tạo yêu cầu song song'},409)
  await request('payables/'+saved.runId+'/reversals/'+r1.reversalId+'/decide',acc.session,{action:'approve'},403)
  await request('payables/'+saved.runId+'/reversals/'+r1.reversalId+'/decide',mgr.session,{action:'reject',note:'ngắn'},400)
  await request('payables/'+saved.runId+'/reversals/'+r1.reversalId+'/decide',mgr.session,{action:'reject',note:'abc😀'},400)
  await request('payables/'+saved.runId+'/reversals/'+r1.reversalId+'/decide',mgr.session,{action:'reject',note:'Cần đối chiếu sao kê ngân hàng trước'})
  await request('payables/'+saved.runId+'/reversals/'+r1.reversalId+'/decide',own.session,{action:'approve'},409)
  assert.equal((await onHome()).hasPendingReversal,false)

  const r2=await (await request('payables/'+saved.runId+'/reversals',acc.session,{targetSequence:1,reason:'Bấm nhầm đợt cần rút lại'})).json()
  await request('payables/'+saved.runId+'/reversals/'+r2.reversalId+'/decide',own.session,{action:'cancel'},403)
  await request('payables/'+saved.runId+'/reversals/'+r2.reversalId+'/decide',acc.session,{action:'cancel',note:'Rút yêu cầu'})

  // Accountant requests reversal of #1 again -> Manager approves -> reopens Paid payable to Partial (320,000 / 570,000)!
  const reason='Ghi nhầm 250.000đ thay vì 200.000đ'.padEnd(300,'x')
  const note='Đã kiểm tra sao kê'.padEnd(300,'y')
  const r3=await (await request('payables/'+saved.runId+'/reversals',acc.session,{targetSequence:1,reason})).json()
  const decisions=await Promise.all([mgr,own].map(actor=>fetch(api+'/v1/payables/'+saved.runId+'/reversals/'+r3.reversalId+'/decide',{
    method:'POST',headers:{...headers(),Cookie:actor.session},body:JSON.stringify({action:'approve',note}),
    signal:AbortSignal.timeout(10000)
  })))
  assert.deepEqual(decisions.map(r=>r.status).sort(),[200,409])
  assert.equal((await decisions.find(r=>r.status===409)!.json()).code,'already_resolved')
  const approved=await decisions.find(r=>r.ok)!.json()
  assert.equal(approved.status,'Approved')
  assert.equal(approved.reversalSequence,3)
  assert.equal(approved.paidAmount,'320000')
  assert.equal(approved.remainingAmount,'250000')
  assert.equal(approved.payableStatus,'Partial')
  const reopened=await (await request('payables/'+saved.runId,acc.session)).json()
  assert.equal(reopened.item.paidAt,null)
  assert.equal(reopened.item.totalAmount,'570000')
  assert.equal(reopened.item.paymentCount,1)
  assert.equal(reopened.item.ledgerCount,3)
  assert.equal(reopened.item.lastPaidDate,'2026-12-11')
  assert.equal(reopened.payments[0].reversedBySequence,3)
  assert.equal(reopened.payments[2].amount,'-250000')
  assert.equal(reopened.payments[2].reversalReason,reason)
  assert.equal(reopened.payments[2].reversalDecisionNote,note)
  assert.equal(reopened.payments[2].actorId,reopened.reversals[0].resolvedById)
  const locked=await request('reconciliations?vendorId='+vid+'&month=2026-12-01',rec.session,
    {factory:[{...basic,row:2,amount:570000}],vendor:[{...basic,row:2,amount:570000}]},409)
  assert.equal((await locked.json()).code,'period_locked')

  // Cannot reverse #1 again or reverse the reversal row #3
  await request('payables/'+saved.runId+'/reversals',acc.session,{targetSequence:1,reason:'Thử đảo lần hai'},409)
  await request('payables/'+saved.runId+'/reversals',acc.session,{targetSequence:3,reason:'Thử đảo bút toán đảo'},400)

  // Original recorder (Owner) cannot approve reversal requested by Accountant on Owner's own payment
  const saved2=await (await request('reconciliations?vendorId='+vid+'&month=2026-11-01',rec.session,
    {factory:[{...basic,row:2,amount:300000}],vendor:[{...basic,row:2,amount:300000}]})).json()
  await request('reconciliations/'+saved2.runId+'/approval',rec.session,{action:'confirm',from:'Pending',amount:'300000',note:'Chốt 300.000đ'})
  await request('reconciliations/'+saved2.runId+'/approval',mgr.session,{action:'approve',from:'Confirmed'})
  await request('payables/'+saved2.runId+'/payments',own.session,{amount:'100000',reference:'OWN-1',expectedSequence:0,paidDate:'2026-12-10'})
  const rOwn=await (await request('payables/'+saved2.runId+'/reversals',acc.session,{targetSequence:1,reason:'Chủ DN ghi nhầm đợt thanh toán'})).json()
  // While reversal is pending, new payments on BOTH Payables and Approvals routes are blocked (409)
  const blockedPartial=await request('payables/'+saved2.runId+'/payments',acc.session,{amount:'50000',reference:'BLK-1',expectedSequence:1,paidDate:'2026-12-10'},409)
  const blockedFull=await request('reconciliations/'+saved2.runId+'/approval',acc.session,{action:'pay',from:'Approved',reference:'BLK-2',expectedSequence:1},409)
  for(const blocked of [blockedPartial,blockedFull]) assert.equal((await blocked.json()).code,'pending_reversal')
  await request('payables/'+saved2.runId+'/reversals/'+rOwn.reversalId+'/decide',own.session,{action:'approve'},403)
  await request('payables/'+saved2.runId+'/reversals/'+rOwn.reversalId+'/decide',own.session,{action:'reject',note:'Thử tự từ chối'},403)
  await request('payables/'+saved2.runId+'/reversals/'+rOwn.reversalId+'/decide',mgr.session,{action:'approve'})
  const reviewPath='reconciliations/'+saved2.runId+'/approval'
  const zeroed=(await (await request(reviewPath,acc.session)).json()).payable
  assert.equal(zeroed.status,'Unpaid')
  assert.equal(zeroed.paymentCount,0)
  assert.equal(zeroed.lastPaidDate,null)
  assert.equal(zeroed.ledgerCount,2)
  const pay={action:'pay',from:'Approved',reference:'OWN-1'}
  await request(reviewPath,acc.session,{...pay,expectedSequence:zeroed.paymentCount},409)
  await request(reviewPath,acc.session,{...pay,expectedSequence:zeroed.ledgerCount})
  const ownRequest=await (await request('payables/'+saved2.runId+'/reversals',own.session,
    {targetSequence:3,reason:'Kiểm tra đảo toàn bộ sau tất toán'})).json()
  const decide='payables/'+saved2.runId+'/reversals/'+ownRequest.reversalId+'/decide'
  await request(decide,own.session,{action:'approve'},403)
  const unpaid=await (await request(decide,mgr.session,{action:'approve'})).json()
  assert.deepEqual([unpaid.payableStatus,unpaid.paidAmount,unpaid.remainingAmount],['Unpaid','0','300000'])

  // Back on saved (570k): UNC-001 can now be reused! Re-settle via #4 (200k UNC-001) + #5 (50k UNC-003) -> Paid again (Step 5)!
  const p4=await (await request('payables/'+saved.runId+'/payments',acc.session,{amount:'200000',reference:'UNC-001',expectedSequence:3,paidDate:'2026-12-12'})).json()
  assert.equal(p4.sequence,4)
  assert.equal(p4.remainingAmount,'50000')
  // The final entry was recorded later but actually paid before #4.
  const p5=await (await request('payables/'+saved.runId+'/payments',acc.session,{amount:'50000',reference:'UNC-003',expectedSequence:4,paidDate:'2026-12-09'})).json()
  assert.equal(p5.sequence,5)
  assert.equal(p5.state,'Paid')
  assert.equal(p5.paidAmount,'570000')

  const approvalDetail=await (await request('reconciliations/'+saved.runId+'/approval',own.session)).json()
  assert.equal(approvalDetail.payable.lastPaidDate,'2026-12-12')
  assert.deepEqual(approvalDetail.events.map((e:any)=>e.state),['Pending','Confirmed','Approved','Paid','Approved','Paid'])

  // Admin audit detail & export include reversal trail with exact ledger sum = 570,000
  const adminDetail=await post('companies/'+tid+'/payables/'+saved.runId,{reason:'Kiểm toán bút toán đảo'})
  assert.equal(adminDetail.payments.length,5)
  assert.equal(adminDetail.reversals.length,3)
  const history=await (await request('reconciliations/'+saved.runId+'?includeContract=true',acc.session)).json()
  const auditedHistory=await post('companies/'+tid+'/runs/'+saved.runId+'?includeContract=true',{reason:'Kiểm tra lịch sử sau khi đảo'})
  for(const detail of [history,auditedHistory]){
    assert.deepEqual(detail.payments,adminDetail.payments)
    assert.deepEqual(detail.events,approvalDetail.events)
    assert.equal(detail.payable.paidAmount,'570000')
  }
  const netSum=adminDetail.payments.reduce((s:bigint,p:any)=>s+BigInt(p.amount),0n)
  assert.equal(netSum,570000n)
  const auditReason='Đối chiếu sổ sau duyệt đảo'
  const exported=await post('companies/'+tid+'/payables/export',{reason:auditReason})
  assert.deepEqual(exported.payments.filter((p:any)=>p.runId===saved.runId),adminDetail.payments)
  assert.deepEqual(exported.reversals.filter((r:any)=>r.runId===saved.runId),adminDetail.reversals)
  for(const item of exported.items){
    const rows=exported.payments.filter((p:any)=>p.runId===item.runId)
    assert.equal(rows.length,item.ledgerCount)
    assert.equal(rows.reduce((s:bigint,p:any)=>s+BigInt(p.amount),0n),BigInt(item.paidAmount))
  }
  const events=(await (await request('admin',admin)).json()).events
  assert.ok(events.some((e:any)=>e.tenantId===tid&&e.reason===auditReason&&e.action==='Yêu cầu xuất báo cáo công nợ'))
})

test('lịch Vercel gọi đúng API lúc 8 giờ Việt Nam và từ chối yêu cầu thiếu quyền',async()=>{
  const config=JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url),'utf8'))
  const matching=config.crons.filter((c:{path:string})=>c.path==='/api/cron/payable-reminders')
  assert.equal(matching.length,1)
  assert.equal(matching[0].schedule,'0 1 * * *')
  const url=api+'/cron/payable-reminders'
  const key=process.env.CRON_SECRET!
  assert.ok(key.length>=32)
  const wrong=key.slice(0,-1)+(key.endsWith('0')?'1':'0')
  for(const authorization of ['','Bearer '+wrong,'Basic '+key]){
    const result=await fetch(url,{headers:{Authorization:authorization,Cookie:admin}})
    assert.equal(result.status,401)
    assert.match(result.headers.get('cache-control')??'',/no-store/)
  }
  assert.equal(delivery.reminders.length,0)
})

test('nhắc công nợ qua email theo ngày Việt Nam, đúng người, không gửi trùng',async t=>{
  const route='payables/reminders'
  const trigger=(secret?:string,session='')=>fetch(api+'/cron/payable-reminders',{
    headers:{Cookie:session,...(secret?{Authorization:'Bearer '+secret}:{})},signal:AbortSignal.timeout(20000)
  })
  const dispatch=()=>trigger(process.env.CRON_SECRET)
  const create=async(name:string)=>{
    const tid=(await post('companies',{name,plan:'Pro',accessUntil:'2099-12-31'})).tenantId
    const path='companies/'+tid
    const vid=(await post(path+'/vendors',{code:'PRIVATE',name:'Nhà thầu bí mật'})).vendorId
    const member=async(workRole:string)=>{
      const u=await post(path+'/users',{email:crypto.randomUUID()+'@example.invalid',phone,workRole})
      const permanent=crypto.randomUUID()
      const session=await login(u.email,u.password,permanent)
      const preference=async(enabled?:boolean)=>(await request(route,session,enabled===undefined?undefined:{enabled})).json()
      return {...u,session,preference,permanent}
    }
    const owner=await member('Owner'), manager=await member('Manager')
    const today=(await owner.preference()).today
    const day=(offset:number)=>new Date(Date.parse(today)+offset*86400000).toISOString().slice(0,10)
    let index=0
    const add=async(offset?:number)=>{
      const month='2026-'+String(++index).padStart(2,'0')+'-01'
      const rows=[{...basic,row:2,amount:123456}]
      const {runId}=await (await request('reconciliations?vendorId='+vid+'&month='+month,owner.session,
        {factory:rows,vendor:rows})).json()
      const review='reconciliations/'+runId+'/approval'
      await request(review,owner.session,{action:'confirm',from:'Pending',amount:'123456',note:'Chốt kỳ thử nghiệm'})
      await request(review,manager.session,{action:'approve',from:'Confirmed',dueDate:offset===undefined?undefined:day(offset)})
      return runId
    }
    return {path,owner,manager,today,day,member,add}
  }
  const a=await create('Doanh nghiệp A')
  const b=await create('Doanh nghiệp B')
  const acc=await a.member('Accountant')
  const rec=await a.member('Reconciler')
  assert.equal(a.today,new Date(Date.now()+7*3600000).toISOString().slice(0,10))
  await t.test('cài đặt chỉ nhận boolean, không đổi người nhận hay cho phép thao tác từ nguồn khác',async()=>{
    await request(route,admin,{enabled:true},403)
    await request(route,rec.session,undefined,403)
    await request(route,'',{enabled:true},401)
    for(const enabled of [null,1,'true',{}]) await request(route,acc.session,{enabled},400)
    await request(route,acc.session,{enabled:true,userId:a.owner.userId},400)
    const submit=(body:string,origin:string)=>fetch(api+'/v1/'+route,{
      method:'POST',headers:{...headers(),Cookie:acc.session,Origin:origin},body
    })
    assert.equal((await submit('{"enabled":true,"enabled":false}','https://127.0.0.1:5191')).status,400)
    assert.equal((await submit('{"enabled":true}','https://example.invalid')).status,403)
    const state=await acc.preference()
    assert.equal(state.enabled,false)
    assert.equal(state.configured,true)
    assert.equal(state.local,true)
    assert.equal(state.status,null)
    assert.equal(state.sentAt,null)
  })
  await request(route,admin,undefined,403)
  await request(route,'',undefined,401)
  await request(route,rec.session,{enabled:true},403)
  await request(route,acc.session,{enabled:true,email:a.owner.email},400)
  await request(route,acc.session,{},400)
  assert.equal((await trigger(undefined,admin)).status,401)
  assert.equal((await trigger('wrong',acc.session)).status,401)
  assert.equal((await a.owner.preference()).enabled,false)
  assert.equal((await acc.preference(true)).enabled,true)
  assert.equal((await a.manager.preference(true)).enabled,true)
  await a.manager.preference(false)
  await b.owner.preference(true)
  assert.deepEqual(await (await dispatch()).json(),{sent:0,failed:0})
  assert.equal((await acc.preference()).attemptDay,null)
  const overdue=await a.add(-1)
  await request('payables/'+overdue+'/payments',acc.session,{amount:'1000',reference:'HIDDEN',expectedSequence:0})
  await a.add(0)
  await a.add(1)
  await a.add(7)
  await a.add(8)
  await a.add()
  const paid=await a.add(-2)
  await request('payables/'+paid+'/payments',acc.session,{amount:'123456',reference:'PAID',expectedSequence:0})
  await b.add(0)
  assert.deepEqual((await acc.preference()).summary,{overdue:1,dueToday:1,upcoming:2,count:4})
  assert.deepEqual((await b.owner.preference()).summary,{overdue:0,dueToday:1,upcoming:0,count:1})
  await t.test('chỉ GET có khóa đúng được phép kích gửi khi có kỳ cần nhắc',async()=>{
    // Methods outside the controller route reach MapFallback in Program.cs.
    for(const method of ['HEAD','POST']){
      const response=await fetch(api+'/cron/payable-reminders',{method,
        headers:{'X-VendorCheck':'1',Authorization:'Bearer '+process.env.CRON_SECRET}})
      assert.equal(response.status,404,method+' returned '+response.status)
    }
    assert.equal((await trigger(undefined,acc.session)).status,401)
    assert.equal(delivery.reminders.length,0)
    assert.equal((await acc.preference()).attemptDay,null)
    assert.equal((await b.owner.preference()).attemptDay,null)
  })
  const simultaneous=await Promise.all(Array.from({length:8},dispatch))
  for(const r of simultaneous) assert.equal(r.status,200)
  const results=await Promise.all(simultaneous.map(r=>r.json()))
  assert.equal(results.reduce((sum,r)=>sum+r.sent,0),2)
  assert.deepEqual(delivery.reminders.map(m=>m.to).sort(),[acc.email,b.owner.email].sort())
  const first=delivery.reminders.find(m=>m.to===acc.email)!.body
  assert.match(first,/Đã quá hạn · 1 kỳ/)
  assert.match(first,/Đến hạn hôm nay · 1 kỳ/)
  assert.match(first,/Đến hạn trong 7 ngày tới · 2 kỳ/)
  assert.match(first,/mở mục Công nợ/)
  assert.match(first,/Tắt nhắc hạn/)
  assert.ok(first.includes(a.day(7).split('-').reverse().join('/')))
  assert.doesNotMatch(first,/PRIVATE|bí mật|HIDDEN|123456|123\.456|@/)
  assert.match(delivery.reminders.find(m=>m.to===b.owner.email)!.body,/Đã quá hạn · 0 kỳ/)
  const state=await acc.preference()
  assert.equal(state.attemptDay,a.today)
  assert.equal(state.status,'Sent')
  assert.ok(state.sentAt)
  await acc.preference(false)
  await acc.preference(true)
  assert.equal((await acc.preference()).sentAt,state.sentAt)
  await a.manager.preference(true)
  await post('users/'+a.manager.userId+'/work-role',{workRole:'Reconciler'})
  await b.manager.preference(true)
  await post(b.path+'/access',{blocked:true})
  await a.owner.preference(true)
  await post('users/'+a.owner.userId+'/block')
  assert.deepEqual(await (await dispatch()).json(),{sent:0,failed:0})
  await post('users/'+a.owner.userId+'/unblock')
  await post(b.path+'/access',{blocked:false})
  await post(b.path+'/access',{accessUntil:'2020-01-01'})
  delivery.rejectReminders.add(a.owner.email)
  const rejected=await dispatch()
  assert.equal(rejected.status,502)
  assert.deepEqual(await rejected.json(),{sent:0,failed:1})
  delivery.rejectReminders.clear()
  assert.deepEqual(await (await dispatch()).json(),{sent:0,failed:0})
  assert.equal(delivery.reminders.length,2)
  // Simulate the first dispatch on the next VN calendar day in the isolated test database.
  assert.match(acc.userId,/^[a-f0-9-]{36}$/)
  const tenantId=a.path.split('/')[1]
  assert.match(tenantId,/^[a-f0-9-]{36}$/)
  execFileSync('psql',['-X','-w','-h','127.0.0.1','-p','55432','-U','vendorcheck_owner','-d',process.env.VC_TEST_DATABASE!,'-v','ON_ERROR_STOP=1'],
    {input:`BEGIN; SET LOCAL vendorcheck.tenant_id='${tenantId}';
        UPDATE "Users" SET "ReminderAttemptDay"="ReminderAttemptDay"-1 WHERE "UserId"='${acc.userId}'; COMMIT;`})
  assert.deepEqual(await (await dispatch()).json(),{sent:1,failed:0})
  assert.equal(delivery.reminders.at(-1)!.to,acc.email)

  await t.test('đổi hạn, đảo khoản đã tất toán và trả đủ lại cập nhật đúng số kỳ',async()=>{
    const c=await create('Đổi hạn và đảo thanh toán')
    const id=await c.add(8)
    const path='payables/'+id
    await c.owner.preference(true)
    assert.equal((await c.owner.preference()).summary.count,0)
    assert.deepEqual(await (await dispatch()).json(),{sent:0,failed:0})
    for(const [offset,group] of [[7,'upcoming'],[0,'dueToday'],[-1,'overdue']] as const){
      await request(path+'/due-date',c.manager.session,{dueDate:c.day(offset)})
      const {summary}=await c.owner.preference()
      assert.equal(summary.count,1)
      assert.equal(summary[group],1)
    }
    const payment={amount:'123456',reference:'REOPEN',expectedSequence:0}
    await request(path+'/payments',c.owner.session,payment)
    const reversal=await (await request(path+'/reversals',c.owner.session,
      {targetSequence:1,reason:'Kiểm tra kỳ đã tất toán'})).json()
    assert.equal((await c.owner.preference()).summary.count,0)
    assert.deepEqual(await (await dispatch()).json(),{sent:0,failed:0})
    await request(path+'/reversals/'+reversal.reversalId+'/decide',c.manager.session,{action:'approve'})
    assert.equal((await c.owner.preference()).summary.overdue,1)
    assert.deepEqual(await (await dispatch()).json(),{sent:1,failed:0})
    assert.equal(delivery.reminders.at(-1)!.to,c.owner.email)
    await request(path+'/payments',c.owner.session,{...payment,expectedSequence:2})
    assert.equal((await c.owner.preference()).summary.count,0)
  })

  await t.test('SMTP từ chối hoặc ngắt sau DATA không gửi lặp và không cản hộp thư khác',async()=>{
    const c=await create('Ba hộp thư cùng doanh nghiệp')
    const accountant=await c.member('Accountant')
    await c.add(0)
    for(const u of [c.owner,c.manager,accountant]) await u.preference(true)
    const before=delivery.reminders.length
    delivery.rejectReminders.add(c.owner.email)
    delivery.disconnectAfterData.add(accountant.email)
    try{
      const result=await dispatch()
      assert.equal(result.status,502)
      assert.deepEqual(await result.json(),{sent:1,failed:2})
    }finally{
      delivery.rejectReminders.delete(c.owner.email)
      delivery.disconnectAfterData.delete(accountant.email)
    }
    for(const u of [c.owner,accountant]){
      const status=await u.preference()
      assert.equal(status.status,'Failed')
      assert.equal(status.attemptDay,c.today)
      assert.equal(status.sentAt,null)
      await u.preference(false)
      await u.preference(true)
    }
    assert.equal((await c.manager.preference()).status,'Sent')
    assert.deepEqual(await (await dispatch()).json(),{sent:0,failed:0})
    assert.deepEqual(delivery.reminders.slice(before).map(m=>m.to).sort(),[c.manager.email,accountant.email].sort())
  })

  await t.test('đăng xuất vẫn nhận, mật khẩu tạm dừng nhận, ngày cuối gói vẫn gửi',async()=>{
    const c=await create('Kiểm tra hiệu lực tài khoản')
    await c.add(1)
    await c.manager.preference(true)
    await c.owner.preference(true)
    await request('auth/logout',c.manager.session,{},204)
    await request(route,c.manager.session,undefined,401)
    const reset=await post('users/'+c.owner.userId+'/reset')
    await request(route,c.owner.session,{enabled:false},401)
    await post(c.path+'/access',{accessUntil:c.today})
    assert.deepEqual(await (await dispatch()).json(),{sent:1,failed:0})
    assert.equal(delivery.reminders.at(-1)!.to,c.manager.email)
    const manager=await login(c.manager.email,c.manager.permanent)
    const status=await (await request(route,manager)).json()
    assert.equal(status.enabled,true)
    assert.equal(status.status,'Sent')
    const owner=await login(c.owner.email,reset.password,crypto.randomUUID())
    const skipped=await (await request(route,owner)).json()
    assert.equal(skipped.enabled,true)
    assert.equal(skipped.attemptDay,null)
    assert.deepEqual(await (await dispatch()).json(),{sent:1,failed:0})
    assert.equal(delivery.reminders.at(-1)!.to,c.owner.email)
  })
})

test('gói dịch vụ · bảng giá, OTP sau hết hạn và webhook SePay',async t=>{
  const adminRoute='admin/subscriptions'
  const dashboard=async()=> (await request(adminRoute,admin)).json()
  const price={plan:'Basic',months:3,revision:0,amount:390000,tenantRevision:0}
  const path='subscriptions/orders'
  const get=async(s:string)=>(await request('subscriptions',s)).json()
  const id=(await post('companies',{name:'Subscription demo',plan:'Trial',accessUntil:'2099-01-31'})).tenantId
  const root='companies/'+id
  const owner=await post(root+'/users',{email:crypto.randomUUID()+'@example.invalid',phone,workRole:'Owner'})
  const other=await post(root+'/users',{email:crypto.randomUUID()+'@example.invalid',phone,workRole:'Accountant'})
  const pass=crypto.randomUUID(),pass2=crypto.randomUUID()
  let s=await login(owner.email,owner.password,pass)
  const a=await login(other.email,other.password,pass2)
  price.tenantRevision=(await get(s)).tenantRevision
  const load=async()=> (await get(s)).orders
  let number=101
  async function notify(code:string,changes:object={},age=0,bad=false){
    const body=JSON.stringify({id:number++,gateway:'DemoBank',accountNumber:'0000000000',code,subAccount:null,
      transferAmount:390000,transferType:'in',content:'Thanh toan '+code,
      transactionDate:new Date(Date.now()+7*3600000).toISOString().slice(0,19).replace('T',' '),...changes},null,2)
    const ts=String(Math.floor(Date.now()/1000)-age)
    const sig=createHmac('sha256',process.env.VC_SEPAY_HMAC_SECRET!).update(ts+'.'+body).digest('hex')
    return fetch(api+'/webhooks/sepay',{method:'POST',body:bad?body+' ':body,headers:{
      'Content-Type':'application/json','X-SePay-Timestamp':ts,'X-SePay-Signature':'sha256='+sig}})
  }
  async function deliver(code:string,changes:object={}){
    const response=await notify(code,changes)
    assert.equal(response.status,201)
    assert.deepEqual(await response.json(),{success:true})
  }
  const vnDateTime=(ms:number)=>new Date(ms+7*3600000).toISOString().slice(0,19).replace('T',' ')
  // Exercise second 19 of a minute deterministically, even when the test starts at :00.
  function setOrderTime(code:string,created:number,tenantId=id){
    assert.match(code,/^VCK[A-F0-9]{16}$/)
    assert.match(tenantId,/^[a-f0-9-]{36}$/)
    const start=new Date(created).toISOString()
    // FORCE RLS also applies to the fixture owner. Scope this transaction to one test order.
    const result=execFileSync('psql',['-X','-w','-qAt','-h','127.0.0.1','-p','55432','-U','vendorcheck_owner','-d',process.env.VC_TEST_DATABASE!,'-v','ON_ERROR_STOP=1'],
      {encoding:'utf8',input:`BEGIN;
        CREATE POLICY test_order_time ON "SubscriptionOrders" TO vendorcheck_owner
          USING ("Code"='${code}' AND "TenantId"='${tenantId}' AND "Status"='Pending');
        UPDATE "SubscriptionOrders" SET "CreatedAt"='${start}',"ExpiresAt"=timestamptz '${start}'+interval '30 minutes'
        WHERE "Code"='${code}' AND "TenantId"='${tenantId}' AND "Status"='Pending' RETURNING "Code";
        DROP POLICY test_order_time ON "SubscriptionOrders"; COMMIT;`})
    assert.equal(result.trim(),code)
  }
  await t.test('chỉ Admin đặt giá, chỉ chủ được mua, không có giá thì không lập đơn',async()=>{
    const config=await dashboard()
    assert.equal(config.configuration.ready,true)
    assert.equal(config.prices.length,8)
    assert.equal(config.prices.every((p:any)=>p.amount===null),true)
    await request(adminRoute,s,undefined,403)
    await request(adminRoute+'/prices',s,price,403)
    await request('subscriptions',a,undefined,403)
    await request(path,a,price,403)
    await request(path,admin,price,403)
    await request(path,s,price,409)
    for(const invalid of [{plan:'Trial'},{amount:undefined},{amount:0},{months:2},{amount:3.5}])
      await request(adminRoute+'/prices',admin,{...price,...invalid},400)
    const updated=await post('subscriptions/prices',price)
    await request(adminRoute+'/prices',admin,price,409)
    await request(path,s,price,409)
    Object.assign(price,updated)
    await request(path,s,{...price,amount:1},409)
    assert.ok((await (await request('admin',admin)).json()).events.some((e:any)=>e.action.includes('Đổi giá Basic')))
  })
  const race=await Promise.all([1,2].map(async()=> (await request(path,s,price)).json()))
  const code=race[0].code
  assert.match(code,/^VCK[A-F0-9]{16}$/)
  assert.equal(race[1].code,code)
  assert.equal((await load()).length,1)
  assert.equal((await get(s)).checkout.code,code)
  await t.test('kiểm tra chữ ký trên JSON gốc, thời gian, ngân hàng và chiều chuyển',async()=>{
    assert.equal((await notify(code,{},0,true)).status,401)
    assert.equal((await notify(code,{},301)).status,401)
    assert.equal((await fetch(api+'/webhooks/sepay',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,401)
    for(const change of [{id:0},{transferType:'out'},{gateway:'Wrong'},{accountNumber:'9999'},{code:null},{subAccount:'VA'}])
      await deliver(code,change)
    assert.equal((await load())[0].status,'Pending')
    assert.equal((await get(cookie)).orders.length,0)
    await request(path+'/'+code+'/cancel',cookie,{},404)
    assert.equal((await dashboard()).receipts.length,0)
  })
  await t.test('SePay báo đầu phút tạo đơn, giữ giá và ngày Trial, chỉ cộng một lần khi gửi trùng',async()=>{
    const newPrice=await post('subscriptions/prices',{...price,amount:450000})
    const minute=Math.floor(Date.now()/60000)*60000-60000
    setOrderTime(code,minute+19350)
    assert.equal(Date.parse((await load())[0].createdAt),minute+19350)
    await Promise.all([1,2,3,4].map(()=>deliver(code,{id:900,transactionDate:vnDateTime(minute)})))
    const paid=await request('subscriptions',s)
    const state=await paid.json()
    assert.equal(state.orders[0].status,'Paid')
    assert.equal(state.checkout,null)
    s=paid.headers.get('set-cookie')!.split(';')[0]
    assert.equal(state.plan,'Basic')
    assert.equal(state.accessUntil,'2099-04-30')
    assert.equal(state.orders[0].amount,390000)
    const receipts=(await dashboard()).receipts
    assert.equal(receipts.length,1)
    assert.equal(receipts[0].outcome,'Applied')
    assert.equal(Date.parse(receipts[0].transferredAt),minute)
    await deliver(code,{id:901})
    assert.equal((await get(s)).accessUntil,state.accessUntil)
    await request('auth/me',a,undefined,401)
    await request(path,s,{...price,plan:'Pro'},409)
    await request(path,s,{...price,...newPrice},409)
    await request('admin/'+root+'/access',admin,{accessUntil:'2098-01-01',revision:price.tenantRevision},409)
    Object.assign(price,newPrice,{tenantRevision:state.tenantRevision})
  })
  await t.test('không chấp nhận phút trước, giây khác 00 trước đơn, thời điểm tương lai hoặc QR hết hạn',async()=>{
    const minute=Math.floor(Date.now()/60000)*60000-60000
    for(const [tx,created,stamp,outcome] of [
      [907,minute+19350,minute-60000,'InvalidTime'],
      [908,minute+19350,minute+10000,'InvalidTime'],
      [909,minute+19350,minute+10*60000,'InvalidTime'],
      [910,minute-30*60000+19350,minute-30*60000,'Expired']
    ] as const){
      const order=await (await request(path,s,price)).json()
      setOrderTime(order.code,created)
      await deliver(order.code,{id:tx,transferAmount:price.amount,transactionDate:vnDateTime(stamp)})
      assert.equal((await dashboard()).receipts.find((r:any)=>r.id===String(tx)).outcome,outcome)
      const state=await get(s)
      assert.equal(state.orders.find((o:any)=>o.code===order.code).status,'Review')
      assert.equal(state.accessUntil,'2099-04-30')
      await post('subscriptions/receipts/'+tx+'/review',{note:'Đã đối chiếu thời gian'})
    }
  })
  await t.test('thiếu tiền, hủy đơn, webhook muộn, kiểm tra thủ công không tự thay hạn',async()=>{
    const order=await (await request(path,s,price)).json()
    const minute=Math.floor(Date.parse(order.createdAt)/60000)*60000
    await deliver(order.code,{id:902,transferAmount:1,transactionDate:vnDateTime(minute)})
    assert.equal((await load())[0].status,'Review')
    assert.equal((await dashboard()).receipts.find((r:any)=>r.id==='902').outcome,'AmountMismatch')
    await request(path,s,price,409)
    await request(adminRoute+'/receipts/902/review',admin,{note:'x'},400)
    await post('subscriptions/receipts/902/review',{note:'Đã liên hệ đối chiếu'})
    await request(adminRoute+'/receipts/902/review',admin,{note:'Đã đối chiếu rồi'},409)
    assert.equal((await load())[0].status,'Cancelled')
    const cancel=await (await request(path,s,price)).json()
    await request(path+'/'+cancel.code+'/cancel',s,{})
    await deliver(cancel.code,{id:903,transferAmount:450000})
    assert.equal((await load())[0].status,'Cancelled')
    const late=await (await request(path,s,price)).json()
    await deliver(late.code,{id:904,transactionDate:'2000-12-01 11:00:00',transferAmount:450000})
    assert.equal((await load())[0].status,'Review')
    assert.equal((await get(s)).accessUntil,'2099-04-30')
    await post('subscriptions/receipts/904/review',{note:'Đã đối chiếu với khách'})
  })
  await t.test('gia hạn cùng gói, khóa thủ công và thay đổi quyền chặn đơn cũ',async()=>{
    const extend=await (await request(path,s,price)).json()
    await deliver(extend.code,{id:900,transferAmount:450000})
    assert.equal((await load())[0].status,'Pending')
    await deliver(extend.code,{transferAmount:450000})
    const applied=await request('subscriptions',s)
    s=applied.headers.get('set-cookie')!.split(';')[0]
    assert.equal((await applied.json()).accessUntil,'2099-07-31')
    price.tenantRevision=(await get(s)).tenantRevision
    const pending=await (await request(path,s,price)).json()
    await post(root+'/access',{blocked:true})
    await login(owner.email,pass,undefined,403)
    await deliver(pending.code,{id:905,transferAmount:450000})
    assert.equal((await dashboard()).receipts.find((r:any)=>r.id==='905').outcome,'Cancelled')
    await post(root+'/access',{blocked:false})
    await request('subscriptions',s,undefined,401)
  })
  await t.test('hết hạn chỉ chủ qua OTP được gia hạn, không đọc dữ liệu trước khi thanh toán',async()=>{
    await post(root+'/access',{accessUntil:'2020-01-01'})
    await login(other.email,pass2,undefined,403)
    s=await login(owner.email,pass)
    const account=await (await request('auth/me',s)).json()
    assert.equal(account.renewalOnly,true)
    for(const route of ['reconciliations','payables','payables/reminders'])await request(route,s,undefined,401)
    const pro=await post('subscriptions/prices',{...price,plan:'Pro',months:12,revision:0})
    const offer=(await get(s)).prices.find((p:any)=>p.plan==='Pro'&&p.months===12)
    const renew=await (await request(path,s,{...pro,tenantRevision:(await get(s)).tenantRevision})).json()
    await deliver(renew.code,{id:906,transferAmount:450000})
    const restored=await (await request('auth/me',s)).json()
    assert.equal(restored.renewalOnly,false)
    assert.equal(restored.plan,'Pro')
    assert.equal(restored.accessUntil,offer.until)
    await request('reconciliations',s)
    await post('subscriptions/prices',{...pro,amount:null})
  })
  await t.test('Basic còn hạn mua Pro theo giá trọn kỳ, giữ ngày cũ, chỉ kích hoạt một lần và không tự hạ gói',async()=>{
    const company=await post('companies',{name:'Upgrade demo',plan:'Basic',accessUntil:'2099-01-31'})
    const buyer=await post('companies/'+company.tenantId+'/users',{email:crypto.randomUUID()+'@example.invalid',phone,workRole:'Owner'})
    const session=await login(buyer.email,buyer.password,crypto.randomUUID())
    const pro=await post('subscriptions/prices',{plan:'Pro',months:3,amount:735000,revision:0})
    const catalogue=await get(session)
    const input={...pro,tenantRevision:catalogue.tenantRevision}
    assert.deepEqual(catalogue.prices.filter((p:any)=>p.plan==='Pro').map((p:any)=>[p.months,p.until]),
      [[1,'2099-02-28'],[3,'2099-04-30'],[6,'2099-07-31'],[12,'2100-01-31']])
    const unpriced=await request(path,session,{...input,months:1,revision:0},409)
    assert.equal((await unpriced.json()).code,'price_changed')
    const discounted=await request(path,session,{...input,amount:pro.amount-price.amount},409)
    assert.equal((await discounted.json()).code,'price_changed')
    const short=await (await request(path,session,input)).json()
    await deliver(short.code,{id:912,transferAmount:pro.amount-1})
    const review=await get(session)
    assert.equal(review.orders[0].status,'Review')
    assert.equal(review.plan,'Basic')
    assert.equal(review.accessUntil,'2099-01-31')
    await post('subscriptions/receipts/912/review',{note:'Đã đối chiếu giao dịch thiếu tiền'})
    const order=await (await request(path,session,input)).json()
    assert.equal(order.amount,735000)
    const pending=await get(session)
    assert.equal(pending.checkout.code,order.code)
    assert.equal(pending.plan,'Basic')
    assert.equal(pending.accessUntil,'2099-01-31')
    await Promise.all([1,2].map(()=>deliver(order.code,{id:911,transferAmount:735000})))
    const response=await request('subscriptions',session)
    const paid=await response.json()
    assert.equal(paid.plan,'Pro')
    assert.equal(paid.accessUntil,'2099-04-30')
    assert.equal(paid.orders[0].status,'Paid')
    assert.equal(paid.checkout,null)
    assert.equal(paid.tenantRevision,catalogue.tenantRevision+1)
    assert.equal(paid.prices.find((p:any)=>p.plan==='Basic'&&p.months===3).until,null)
    const renewed=response.headers.get('set-cookie')!.split(';')[0]
    assert.equal((await (await request('auth/me',renewed)).json()).plan,'Pro')
    const downgrade=await request(path,renewed,{...price,tenantRevision:paid.tenantRevision},409)
    assert.equal((await downgrade.json()).code,'plan_change')
  })
  await t.test('đối soát SePay v2 và thông báo theo đơn',async t=>{
    const company=await post('companies',{name:'API receipt demo',plan:'Basic',accessUntil:'2099-01-31'})
    const users='companies/'+company.tenantId+'/users'
    const buyer=await post(users,{email:crypto.randomUUID()+'@example.invalid',phone,workRole:'Owner'})
    const staff=await post(users,{email:crypto.randomUUID()+'@example.invalid',phone,workRole:'Accountant'})
    let session=await login(buyer.email,buyer.password,crypto.randomUUID())
    const staffCookie=await login(staff.email,staff.password,crypto.randomUUID())
    const check='subscriptions/check',watch='subscriptions/watch'
    let calls=0,status=200,rows:object[]=[],more=false,expected='',blocked:Promise<void>|undefined
    let signal=()=>{}
    const apiMock=createServer(async(req,res)=>{
      const url=new URL(req.url!,'http://127.0.0.1')
      calls++
      assert.equal(req.method,'GET')
      assert.equal(url.pathname,'/v2/transactions')
      assert.equal(url.searchParams.get('q'),expected)
      assert.equal(url.searchParams.get('transfer_type'),'in')
      assert.equal(req.headers.authorization==='Bearer local-test-only',true)
      signal()
      if(blocked)await blocked
      res.writeHead(status,{'Content-Type':'application/json','Retry-After':'8'})
      res.end(JSON.stringify({status:'success',data:rows,meta:{pagination:{current_page:1,total:rows.length,has_more:more}}}))
    })
    await once(apiMock.listen(5194,'127.0.0.1'),'listening')
    t.after(()=>{apiMock.close();apiMock.closeAllConnections()})
    const wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))
    const start=async()=>{
      const catalogue=await get(session)
      assert.equal(catalogue.reconcile,true)
      const order=await (await request(path,session,{...price,tenantRevision:catalogue.tenantRevision})).json()
      expected=order.code
      return {code:order.code}
    }
    const row=()=>({id:crypto.randomUUID(),code:expected,bank_brand_name:'DemoBank',account_number:'0000000000',
      transfer_type:'in',amount_in:450000,amount_out:0,va:null,va_id:null,reference_number:'TEST'+crypto.randomUUID(),
      transaction_date:vnDateTime(Date.now())})
    const receipts=async()=> (await dashboard()).receipts.filter((r:any)=>r.code===expected)
    async function paid(until:string){
      const res=await request('subscriptions',session)
      const data=await res.json()
      assert.equal(data.orders[0].status,'Paid')
      assert.equal(data.accessUntil,until)
      assert.equal(data.checkout,null)
      session=res.headers.get('set-cookie')!.split(';')[0]
    }
    await t.test('đúng chủ và doanh nghiệp, chỉ tra API một lần dù hai tab, webhook muộn không cộng lại',async()=>{
      const input=await start()
      for(const route of [watch,check]){
        await request(route,staffCookie,input,403)
        await request(route,cookie,input,404)
        await request(route,session,{code:'abc'},400)
      }
      assert.equal(calls,0)
      const transfer=row()
      rows=[transfer]
      const watching=request(watch,session,input)
      await wait(100)
      const time=performance.now()
      await Promise.all([request(check,session,input),request(check,session,input)])
      assert.equal((await (await watching).json()).changed,true)
      assert.equal(calls,1)
      await paid('2099-04-30')
      const elapsed=performance.now()-time
      t.diagnostic('API → cập nhật gói local '+Math.round(elapsed)+' ms')
      assert.ok(elapsed<1000)
      await deliver(expected,{id:920,referenceCode:transfer.reference_number,transactionDate:transfer.transaction_date,transferAmount:450000})
      const entries=await receipts()
      assert.equal(entries.length,1)
      assert.equal(entries[0].apiId,transfer.id)
      assert.equal(entries[0].outcome,'Applied')
      assert.equal((await get(session)).accessUntil,'2099-04-30')
    })
    await t.test('webhook đến khi API đang chờ, chỉ ghi một lần',async()=>{
      await wait(450)
      const input=await start(),transfer=row()
      rows=[transfer]
      let release!:()=>void
      blocked=new Promise<void>(resolve=>{release=resolve})
      const queried=new Promise<void>(resolve=>{signal=resolve})
      const checking=request(check,session,input)
      const watching=request(watch,session,input)
      try{
        await Promise.race([queried,wait(1500).then(()=>{throw Error('API did not start')})])
        const time=performance.now()
        await deliver(expected,{id:921,referenceCode:transfer.reference_number,transactionDate:transfer.transaction_date,transferAmount:450000})
        assert.equal((await (await watching).json()).changed,true)
        await paid('2099-07-31')
        const elapsed=performance.now()-time
        t.diagnostic('Webhook → cập nhật gói local '+Math.round(elapsed)+' ms')
        assert.ok(elapsed<1000)
      }finally{release();blocked=undefined;await checking}
      assert.equal((await receipts()).length,1)
    })
    await t.test('không dùng nhầm tài khoản, mã, VA, tiền ra, hạn chế gọi lại',async()=>{
      await wait(450)
      const input=await start(),before=calls
      rows=[{...row(),account_number:'999'},{...row(),code:null},{...row(),va:'VA1'},
        {...row(),transfer_type:'out'},{...row(),bank_brand_name:'Other'}]
      assert.equal((await (await request(check,session,input)).json()).result,'waiting')
      assert.equal((await (await request(check,session,input)).json()).result,'recent')
      assert.equal(calls,before+1)
      assert.equal((await get(session)).checkout.code,expected)
      await request(path+'/'+expected+'/cancel',session,{})
      assert.equal((await (await request(check,session,input)).json()).result,'refresh')
      assert.equal(calls,before+1)
    })
    await t.test('tra sau 3, 10 và 30 giây theo tuổi đơn, hai tab không đẩy lùi lịch tra',async()=>{
      rows=[]
      for(const [ageMs,period] of [[0,3000],[65000,10000],[185000,30000]] as const){
        await wait(450)
        const input=await start(),before=calls
        if(ageMs)setOrderTime(input.code,Date.now()-ageMs,company.tenantId)
        const first=await (await request(check,session,input)).json()
        assert.equal(first.result,'waiting')
        assert.ok(first.retryAfterMs<=period&&first.retryAfterMs>period-1000)
        const deadline=(await get(session)).checkout.nextCheckAt
        assert.ok(Date.parse(deadline)>Date.now())
        await wait(180)
        const again=await (await request(check,session,input)).json()
        assert.equal(again.result,'recent')
        assert.ok(again.retryAfterMs<first.retryAfterMs)
        assert.equal((await get(session)).checkout.nextCheckAt,deadline)
        assert.equal(calls,before+1)
        if(!ageMs){
          await wait(again.retryAfterMs+70)
          const replies=await Promise.all([1,2].map(async()=> (await request(check,session,input)).json()))
          assert.deepEqual(replies.map(r=>r.result).sort(),['recent','waiting'])
          assert.equal(calls,before+2)
        }
        await request(path+'/'+input.code+'/cancel',session,{})
      }
    })
    await t.test('nhiều khoản, trang chưa đủ, thiếu tham chiếu hoặc sai số tiền đều chuyển đối chiếu',async()=>{
      for(const mode of ['multiple','partial','missing','short']){
        await wait(450)
        const input=await start()
        more=mode==='partial'
        rows=mode==='multiple'?[row(),row()]:mode==='missing'?[{...row(),reference_number:null}]:
          mode==='short'?[{...row(),amount_in:1}]:[row()]
        await request(check,session,input)
        const ledger=await receipts()
        assert.equal(ledger.length,rows.length)
        assert.equal((await get(session)).orders[0].status,'Review')
        for(const receipt of ledger){
          assert.equal(receipt.outcome,mode==='short'?'AmountMismatch':'Review')
          await post('subscriptions/receipts/'+receipt.id+'/review',{note:'Đã đối chiếu dữ liệu thử'})
        }
        assert.equal((await get(session)).accessUntil,'2099-07-31')
      }
      more=false
    })
    await t.test('nhận thay đổi từ database kể cả khi không có tín hiệu trong tiến trình',async()=>{
      const input=await start()
      const watching=request(watch,session,input)
      await wait(100)
      const time=performance.now()
      // The cancel endpoint has no in-process notification. Simulate a different instance.
      await request(path+'/'+expected+'/cancel',session,{})
      assert.equal((await (await watching).json()).changed,true)
      assert.equal((await get(session)).orders[0].status,'Cancelled')
      const elapsed=performance.now()-time
      t.diagnostic('Theo dõi qua database local '+Math.round(elapsed)+' ms')
      assert.ok(elapsed<1000)
    })
    await t.test('API gặp lỗi không ngăn webhook và không báo thành công sớm',async()=>{
      await wait(450)
      status=429
      const input=await start()
      rows=[row()]
      const unavailable=await (await request(check,session,input)).json()
      assert.equal(unavailable.result,'unavailable')
      assert.ok(unavailable.retryAfterMs>7000&&unavailable.retryAfterMs<=8000)
      const pending=await get(session)
      assert.equal(pending.checkout.code,expected)
      assert.ok(Date.parse(pending.checkout.nextCheckAt)-Date.parse(pending.now)>7000)
      await deliver(expected,{id:922,transferAmount:450000})
      await paid('2099-10-31')
    })
  })
})

test('yêu cầu dùng thử · quyền riêng tư, nguồn khách, duyệt một lần, xóa và hết hạn',async()=>{
  const route='trial-requests',list='admin/'+route
  const sample={company:'Nhà máy thử nghiệm',contact:'Khách mẫu',phone,email:crypto.randomUUID()+'@example.invalid',
    source:'chodev',interest:'Trial',consent:true}
  const send=(changes={})=>request(route,'',{...sample,...changes},202)
  const query=async(suffix='')=>(await request(list+suffix,admin)).json()
  const act=(id:string,action:string,from='New',code=200)=>request(list+'/'+id,admin,{action,from},code)
  for(const change of [{consent:false},{company:' '},{phone:'123'},{email:'x'},{source:'https://example.invalid'},{status:'Granted'}])
    await request(route,'',{...sample,...change},400)
  await request(list,'',undefined,401)
  const messages=delivery.messages.length
  await send({website:'filled'})
  assert.equal((await query()).items.length,0)
  for(const response of await Promise.all([send(),send({email:sample.email.toUpperCase()})]))
    assert.deepEqual(await response.json(),{received:true})
  assert.equal(delivery.messages.length,messages)
  const inbox=await query('?status=New&source=chodev')
  assert.equal((await (await request('admin',admin)).json()).newTrials,1)
  assert.equal(inbox.items.length,1)
  const lead=inbox.items[0]
  assert.equal(lead.email,sample.email)
  assert.equal(lead.phone,'+84901234567')
  assert.equal(lead.tenantId,null)
  assert.equal((await query('?source=tiktok')).items.length,0)
  await act(lead.id,'Contacted')
  await act(lead.id,'Grant','New',409)
  const grant=()=>fetch(api+'/v1/'+list+'/'+lead.id,{method:'POST',headers:{...headers(),Cookie:admin},
    body:JSON.stringify({from:'Contacted',action:'Grant'})})
  const approvals=await Promise.all([grant(),grant()])
  assert.deepEqual(approvals.map(r=>r.status).sort(),[200,409])
  const result=await approvals.find(r=>r.status===200)!.json()
  const data=await (await request('admin',admin)).json()
  const tenant=data.companies.find((c:any)=>c.tenantId===result.tenantId)
  assert.equal(tenant.plan,'Trial')
  assert.equal(Date.parse(tenant.accessUntil)-Date.parse(data.today),13*86400000)
  assert.equal(data.users.filter((u:any)=>u.tenantId===tenant.tenantId).length,1)
  assert.equal(data.users.find((u:any)=>u.email===lead.email).workRole,'Owner')
  assert.equal(data.newTrials,0)
  const owner=await login(sample.email,result.password,crypto.randomUUID())
  await request(list,owner,undefined,403)
  await request(list+'/'+lead.id,owner,{action:'Delete',from:'Granted'},403)
  await act(lead.id,'Delete','Granted')
  assert.equal((await query()).items.length,0)
  await request('auth/me',owner)
  await send({email:crypto.randomUUID()+'@example.invalid'})
  const other=(await query()).items[0]
  await act(other.id,'Grant','New',409)
  await act(other.id,'Delete')
  await send({company:'Khách hỏi giá',interest:'Basic',source:'facebook'})
  const quote=(await query()).items[0]
  await act(quote.id,'Grant','New',409)
  await act(quote.id,'Closed')
  await act(quote.id,'Grant','Closed',409)
  await act(quote.id,'Delete','Closed')
  const repeat=crypto.randomUUID()+'@example.invalid'
  await send({email:repeat})
  await send({email:crypto.randomUUID()+'@example.invalid'})
  const aged=(await query()).items
  assert.equal(aged.length,2)
  const [old,second]=aged.map((x:{id:string})=>x.id)
  for(const id of [old,second])assert.match(id,/^[a-f0-9-]{36}$/)
  execFileSync('psql',['-X','-w','-qAt','-h','127.0.0.1','-p','55432','-U','vendorcheck_owner','-d',process.env.VC_TEST_DATABASE!,'-v','ON_ERROR_STOP=1'],
    {input:`BEGIN;
      CREATE POLICY test_age ON "TrialRequests" TO vendorcheck_owner USING ("Id" IN ('${old}','${second}'));
      UPDATE "TrialRequests" SET "CreatedAt"=now()-interval '91 days' WHERE "Id" IN ('${old}','${second}');
      DROP POLICY test_age ON "TrialRequests"; COMMIT;`})
  await act(old,'Grant','New',404)
  // The public form can accept a new request even before the daily purge.
  await send({email:repeat,source:'google'})
  const fresh=(await query()).items
  assert.equal(fresh.length,1)
  assert.equal(fresh[0].email,repeat)
  assert.equal(fresh[0].source,'google')
  const viaGoogle=await query('?source=google')
  assert.equal(viaGoogle.items[0].id,fresh[0].id)
  assert.deepEqual(viaGoogle.counts,[{source:'google',status:'New',count:1}])
  assert.equal((await query('?source=chodev')).items.length,0)
  await act(old,'Delete','New',404)
  await act(second,'Delete','New',404)
  await act(fresh[0].id,'Delete')

  const company='Xưởng '+crypto.randomUUID()
  const variant=company.toUpperCase().normalize('NFD').replace(' ','  ')
  await Promise.all([company,variant].map(name=>send({company:name,email:crypto.randomUUID()+'@example.invalid'})))
  const concurrent=(await query()).items
  assert.equal(concurrent.length,2)
  const replies=await Promise.all(concurrent.map(({id}:{id:string})=>fetch(api+'/v1/'+list+'/'+id,{
    method:'POST',headers:{...headers(),Cookie:admin},body:JSON.stringify({from:'New',action:'Grant'})})))
  assert.deepEqual(replies.map(r=>r.status).sort(),[200,409])
  assert.equal((await query('?status=Granted')).items.length,1)
})
