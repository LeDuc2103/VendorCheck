import {randomBytes} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {createServer} from 'node:net'
import {TLSSocket,createSecureContext} from 'node:tls'
import {createServer as createHttps} from 'node:https'
import {once} from 'node:events'
import assert from 'node:assert/strict'

export async function mockDelivery(){
  assert.match(process.env.VC_TEST_DATABASE??'',/^vendorcheck_test_[a-f0-9]{32}$/)
  const passphrase=randomBytes(32).toString('hex')
  const bundle=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-File','backend/https.ps1'],
    {input:passphrase+'\n',encoding:'utf8',windowsHide:true}).trim().split(/\r?\n/)[1]
  const tls={pfx:Buffer.from(bundle,'base64'),passphrase}
  const secureContext=createSecureContext(tls)
  const messages:{channel:string,to:string,code:string,purge:boolean}[]=[]
  const reminders:{to:string,body:string}[]=[]
  const rejectReminders=new Set<string>()
  const disconnectAfterData=new Set<string>()
  function deliver(channel:string,to:string,body:string){
    const code=/VendorCheck: ([0-9]{6}) /.exec(body)?.[1]
    assert.ok(code)
    messages.push({channel,to,code,purge:body.includes('XOA doanh nghiep')})
  }

  const mail=createServer(raw=>{
    let client=raw
    let buffer='',to='',content='',state='hello'
    function write(line:string){client.write(line+'\r\n')}
    function read(chunk:Buffer){
      buffer+=chunk.toString()
      while(buffer.includes('\r\n')){
        const end=buffer.indexOf('\r\n')
        const line=buffer.slice(0,end)
        buffer=buffer.slice(end+2)
        if(state==='body'){
          if(line!=='.'){content+=line+'\n';continue}
          if(/^Content-Transfer-Encoding: base64/im.test(content)){
            state='ready'
            if(rejectReminders.has(to)){write('550 refused');continue}
            const body=Buffer.from(content.slice(content.indexOf('\n\n')+2),'base64').toString('utf8')
            reminders.push({to,body})
            // Delivery may have succeeded even if the sender never receives the final SMTP reply.
            if(disconnectAfterData.has(to)){client.end();return}
            write('250 accepted')
            continue
          }
          deliver('email',to,content)
          state='ready'
          write('250 accepted')
        }else if(line.startsWith('EHLO')){
          write('250-localhost')
          write(client instanceof TLSSocket?'250 AUTH LOGIN':'250 STARTTLS')
        }else if(line==='STARTTLS'){
          write('220 Begin TLS')
          raw.off('data',read)
          client=new TLSSocket(raw,{isServer:true,secureContext})
          client.on('data',read)
        }else if(line.startsWith('AUTH login')||line.startsWith('AUTH LOGIN')){
          assert.ok(client instanceof TLSSocket)
          state=line.split(' ').length===3?'password':'user'
          write('334 '+(state==='password'?'UGFzc3dvcmQ6':'VXNlcm5hbWU6'))
        }else if(state==='user'){
          state='password'
          write('334 UGFzc3dvcmQ6')
        }else if(state==='password'){
          assert.ok(Buffer.from(line,'base64').toString()==='fixture')
          state='ready'
          write('235 authenticated')
        }else if(line.startsWith('MAIL FROM:')){
          assert.equal(state,'ready')
          write('250 sender OK')
        }else if(line.startsWith('RCPT TO:')){
          to=/<([^>]+)>/.exec(line)![1]
          assert.ok(to.endsWith('@example.invalid'))
          write('250 recipient OK')
        }else if(line==='DATA'){
          content=''
          state='body'
          write('354 continue')
        }else if(line==='QUIT'){client.end('221 bye\r\n')}
        else write('500 unexpected')
      }
    }
    raw.on('data',read)
    write('220 localhost ESMTP')
  })
  const sms=createHttps(tls,async (req,res)=>{
    assert.equal(req.method,'POST')
    assert.equal(req.url,'/2010-04-01/Accounts/AC'+'0'.repeat(32)+'/Messages.json')
    assert.equal(req.headers.authorization,'Basic '+Buffer.from('AC'+'0'.repeat(32)+':fixture').toString('base64'))
    let payload=''
    for await(const chunk of req)payload+=chunk.toString()
    const form=new URLSearchParams(payload)
    assert.equal(form.get('From'),'+12025550100')
    const to=form.get('To')!
    if(to==='+12025550199'){res.writeHead(400).end();return}
    deliver('sms',to,form.get('Body')!)
    res.writeHead(201).end('{}')
  })
  await once(mail.listen(5192,'127.0.0.1'),'listening')
  try {await once(sms.listen(5193,'127.0.0.1'),'listening')} catch(e){mail.close();throw e}
  return {messages,reminders,rejectReminders,disconnectAfterData,close(){mail.close();sms.close();sms.closeAllConnections()}}
}
