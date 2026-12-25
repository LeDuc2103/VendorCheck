// Only serve compiled, locally generated frontend assets. No proxy to the real API.
import {createServer} from 'node:http'
import {execFile} from 'node:child_process'
import {existsSync,readFileSync,readdirSync} from 'node:fs'
import {promisify} from 'node:util'
import assert from 'node:assert/strict'

export async function browserServer(script){
  const browser=[process.env.CHROME_PATH,process.env.ProgramFiles+'/Google/Chrome/Application/chrome.exe',
    process.env['ProgramFiles(x86)']+'/Microsoft/Edge/Application/msedge.exe'].find(file=>file&&existsSync(file))
  assert.ok(browser,'Set CHROME_PATH to the Chrome or Edge executable')
  const files=new Map()
  const types={js:'text/javascript',css:'text/css',svg:'image/svg+xml'}
  for(const name of readdirSync('dist/assets')){
    if(!/^[\w.-]+\.(css|js|svg)$/.test(name))continue
    files.set('/assets/'+name,[types[name.split('.').at(-1)],readFileSync('dist/assets/'+name)])
  }
  files.set('/vendorcheck-demo.mp4',['video/mp4',readFileSync('dist/vendorcheck-demo.mp4')])
  for(const name of ['index.html','doi-soat-bang-cong-excel.html','theo-doi-cong-no-nha-thau.html']){
    const html=readFileSync('dist/'+name,'utf8')
    files.set(name==='index.html'?'/':'/'+name,['text/html',html.replace('</body>',()=>'<script>'+script+'</script></body>')])
  }
  const server=createServer((req,res)=>{
    // Chrome's headless window can clamp the viewport. A same-origin frame gives exact CSS widths.
    if(req.url.startsWith('/viewport?')){
      const params=new URL(req.url,'http://127.0.0.1').searchParams
      const w=Number(params.get('width')),h=Number(params.get('height'))
      const page=params.get('page')??'/'
      if(files.get(page)?.[0]!=='text/html')return res.writeHead(404).end()
      const query=params.toString()
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
      return res.end('<!doctype html><body style="margin:0;overflow:hidden"><iframe style="border:0;display:block" width="'+w+
        '" height="'+h+'" src="'+page+'?'+query+'"></iframe></body>')
    }
    const file=files.get(req.url.split('?')[0])
    if(!file)return res.writeHead(404).end()
    res.writeHead(200,{'Content-Type':file[0]==='video/mp4'?file[0]:file[0]+'; charset=utf-8',
      'Content-Length':Buffer.byteLength(file[1])}).end(file[1])
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
  return {
    close:()=>server.close(),
    async run(query='',size='390,844',flags=['--dump-dom']){
      const url='http://127.0.0.1:'+server.address().port+(query.includes('width=')?'/viewport?':'/?')+query
      const {stdout}=await promisify(execFile)(browser,['--headless','--disable-background-networking',
        '--window-size='+size,'--virtual-time-budget=15000',...flags,url],
        {windowsHide:true,timeout:45000,maxBuffer:4*1024*1024})
      return stdout
    }
  }
}

export async function checkBrowser(server,query='',size){
  const html=await server.run(query,size)
  const result=/<body[^>]* data-test="([^"]+)"/.exec(html)?.[1]
  assert.equal(result,'passed',query+' '+(result??'scenario did not finish'))
}
