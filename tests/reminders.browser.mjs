// Exercise the compiled React app with controlled response order, on loopback only.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {execFile} from 'node:child_process'
import {existsSync,readFileSync} from 'node:fs'
import {promisify} from 'node:util'

async function scenario(){
  const account={role:'Owner',workRole:'Accountant',userId:'fixture',email:'fixture@example.invalid',company:'Demo'}
  const today='2026-12-31'
  const settings={today,enabled:false,configured:true,local:false,summary:{overdue:1,dueToday:2,upcoming:3,count:6}}
  let hold=false,release,fail=false,dropReply=false,writes=0
  window.fetch=async(path,options={})=>{
    if(path==='/api/v1/auth/me')return Response.json(account)
    if(path==='/api/v1/reconciliations')return Response.json({runs:[],vendors:[]})
    if(path==='/api/v1/payables')return Response.json({today,items:[]})
    if(path!=='/api/v1/payables/reminders')throw Error('Unexpected request')
    if(options.method==='POST'){
      writes++
      settings.enabled=JSON.parse(options.body).enabled
      if(dropReply)throw new TypeError('Connection lost after save')
    }else if(fail)return new Response('{}',{status:503})
    const snapshot=Response.json(settings)
    if(hold&&options.method==='GET')await new Promise(resolve=>{release=resolve})
    return snapshot
  }
  const panel=()=>document.querySelector('.reminder-settings')
  const toggle=()=>panel()?.querySelector('.buttons button')
  const status=()=>panel()?.querySelector('.pay-badge')?.textContent
  const button=name=>[...document.querySelectorAll('button:not(:disabled)')].find(b=>b.textContent.trim()===name)
  async function wait(predicate,label){
    for(let n=0;n<100;n++){
      if(predicate())return
      await new Promise(resolve=>setTimeout(resolve,10))
    }
    throw Error(label)
  }
  await wait(()=>button('Công nợ'),'navigation')
  button('Công nợ').click()
  await wait(()=>status()==='Đang tắt','default')
  panel().querySelector('.reminder-heading').click()
  await wait(()=>toggle()&&!toggle().disabled,'initial settings')
  hold=true
  button('Tải lại').click()
  await wait(()=>release,'delayed read')
  if(toggle()&&!toggle().disabled)throw Error('stale toggle during reload')
  hold=false
  release()
  await wait(()=>button('Bật nhắc hạn'),'reloaded')
  toggle().click()
  await wait(()=>status()==='Đang bật'&&writes===1&&button('Tải lại'),'save')
  fail=true
  button('Tải lại').click()
  await wait(()=>panel().querySelector('[role=alert]'),'read failure')
  if(toggle()||status()||panel().textContent.includes('Đã bật'))throw Error('stale state after failure')
  fail=false
  settings.configured=false
  button('Tải lại').click()
  await wait(()=>button('Tắt nhắc hạn')&&status()==='Đang bật','allow opt-out without SMTP')
  toggle().click()
  await wait(()=>status()==='Đang tắt'&&writes===2&&button('Tải lại'),'opt-out')
  if(settings.enabled||!toggle().disabled)throw Error('allowing opt-in without SMTP')
  settings.configured=true
  button('Tải lại').click()
  await wait(()=>button('Bật nhắc hạn')&&!panel().querySelector('[role=alert]'),'recovery')
  if(panel().scrollWidth>panel().clientWidth+1)throw Error('mobile overflow')
  dropReply=true
  toggle().click()
  await wait(()=>writes===3&&button('Tải lại'),'lost reply')
  if(toggle()||status()||!panel().querySelector('[role=alert]'))throw Error('stale status after lost save response')
  button('Tải lại').click()
  await wait(()=>status()==='Đang bật'&&writes===3,'recover saved setting without posting twice')
}

test('nhắc hạn trên trình duyệt khi tải chậm, mất kết nối, thiếu SMTP và thử lại',async t=>{
  const browser=[process.env.CHROME_PATH,process.env.ProgramFiles+'/Google/Chrome/Application/chrome.exe',
    process.env['ProgramFiles(x86)']+'/Microsoft/Edge/Application/msedge.exe'].find(file=>file&&existsSync(file))
  assert.ok(browser,'Set CHROME_PATH to the Chrome or Edge executable')
  const html=readFileSync('dist/index.html','utf8')
  const files=new Map()
  for(const [path] of html.matchAll(/\/assets\/[\w.-]+\.(?:css|js)/g)){
    files.set(path,[path.endsWith('.css')?'text/css':'text/javascript',readFileSync('dist'+path)])
  }
  const script='('+scenario.toString()+')().then(()=>document.body.dataset.test="passed",e=>document.body.dataset.test=e.message)'
  files.set('/',['text/html',html.replace('</body>','<script>'+script+'</script></body>')])
  const server=createServer((req,res)=>{
    const file=files.get(req.url)
    if(!file)return res.writeHead(404).end()
    res.writeHead(200,{'Content-Type':file[0]+'; charset=utf-8'}).end(file[1])
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  const {stdout}=await promisify(execFile)(browser,['--headless','--disable-background-networking',
    '--window-size=390,844','--dump-dom','--virtual-time-budget=10000','http://127.0.0.1:'+server.address().port],
    {windowsHide:true,timeout:30000})
  assert.equal(/<body[^>]* data-test="([^"]+)"/.exec(stdout)?.[1],'passed')
})
