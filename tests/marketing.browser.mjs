import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import ExcelJS from 'exceljs'
import {browserServer,checkBrowser} from './browser.mjs'

const origin='https://vendorcheck-theta.vercel.app'
const pages=['/','/doi-soat-bang-cong-excel.html','/theo-doi-cong-no-nha-thau.html']
const downloads=['/mau-doi-soat-bang-cong.xlsx','/mau-cong-no-nha-thau.xlsx']
const read=path=>readFileSync('dist'+path,'utf8')

test('Google đọc đủ HTML, đường dẫn chuẩn, sơ đồ, liên kết nội bộ và dữ liệu có cấu trúc',()=>{
  assert.ok(read('/robots.txt').includes('Sitemap: '+origin+'/sitemap.xml'))
  const urls=Array.from(read('/sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g),m=>m[1])
  assert.deepEqual(urls,pages.map(path=>origin+path))
  const titles=new Set(),descriptions=new Set()
  for(const [i,path] of pages.entries()){
    const page=read(path==='/'?'/index.html':path)
    if(!i)assert.match(page.split('</head>')[0],/<meta name="google-site-verification" content="[a-zA-Z0-9_-]+"\s*\/?>/)
    assert.equal(page.match(/<h1>/g)?.length,1)
    assert.ok(page.includes('<link rel="canonical" href="'+origin+path+'">'))
    assert.ok(page.includes('property="og:url" content="'+origin+path+'"'))
    assert.ok(!page.includes('noindex')&&!page.includes('utm_source='))
    const schema=JSON.parse(page.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1])
    assert.equal(schema.url,origin+path)
    assert.equal(schema['@type'],i?'Article':'WebSite')
    titles.add(page.match(/<title>(.*?)<\/title>/)[1])
    descriptions.add(page.match(/name="description" content="([^"]+)"/)[1])
    for(const other of pages)if(other!==path)assert.ok(page.includes('href="'+other+'"'))
    if(i){
      assert.ok(page.includes('<h1>'+schema.headline+'</h1>'))
      assert.ok(page.includes('href="'+downloads[i-1]+'"'))
    }
  }
  assert.equal(titles.size,3)
  assert.equal(descriptions.size,3)
})

test('mẫu tải miễn phí dùng dữ liệu giả, tổng số tiền khớp với trang hướng dẫn',async()=>{
  const books=await Promise.all(downloads.map(async file=>{
    const book=new ExcelJS.Workbook()
    await book.xlsx.readFile('dist'+file)
    assert.equal(book.creator,'VendorCheck')
    for(const sheet of book.worksheets)sheet.eachRow(row=>row.eachCell(cell=>{
      assert.ok(!cell.hyperlink&&!cell.formula?.includes('['))
    }))
    return book
  }))
  const reconciliation=books[0].getWorksheet('Đối soát')
  assert.deepEqual(['B9','C9','D9','G9'].map(addr=>reconciliation.getCell(addr).result),[1010000,1015000,5000,3])
  assert.equal(reconciliation.getCell('G14').result,'Sai đơn giá')
  const ledger=books[1].getWorksheet('Công nợ')
  assert.equal(ledger.getCell('F6').result,360000)
  assert.equal(ledger.getCell('E6').result,650000)
})

async function exercise(){
  const q=selector=>document.querySelector(selector)
  const check=(condition,message)=>{if(!condition)throw Error(message)}
  async function wait(test,reason){
    for(let i=0;i<250;i++){
      if(test())return
      await new Promise(resolve=>setTimeout(resolve,10))
    }
    throw Error(reason)
  }
  const query=new URLSearchParams(location.search)
  const source=query.get('utm_source')
  const errors=[]
  addEventListener('error',event=>errors.push(event.message))
  const posts=[]
  window.fetch=async(url,options)=>{
    if(url==='/api/v1/auth/me')return new Response('',{status:401})
    check(url==='/api/v1/trial-requests','Unexpected call')
    posts.push(JSON.parse(options.body))
    return Response.json({received:true},{status:202})
  }
  const guide=location.pathname!=='/'
  await wait(()=>q(guide?'.vc-other':'.vc-guide-links a')?.search==='?utm_source='+source,'Missing source in link')
  for(const [w,h] of [[320,640],[375,812],[390,844],[667,375],[768,1024],[820,1180],[1024,768],[1366,768],[1920,1080]]){
    frameElement.width=w
    frameElement.height=h
    check(innerWidth===w&&document.documentElement.scrollWidth<=w+1,'Overflow '+w)
    for(const row of document.querySelectorAll('.vc-head-actions,.vc-ctas')){
      const controls=[...row.children].filter(el=>el.offsetWidth)
      check(controls.every(el=>el.offsetHeight>=44&&el.offsetHeight===controls[0].offsetHeight),
        'Button height '+row.className+' at '+w)
    }
  }
  frameElement.width=390
  frameElement.height=844
  if(!guide){
    check([...document.querySelectorAll('.vc-guide-links a')].every(a=>a.search==='?utm_source='+source),'Leaked URL')
    check(!posts.length,'Early contact')
    q('.vc-menu').click()
    await wait(()=>q('.vc-mast nav.is-open'),'Menu')
  }else{
    check(q('.vc-login').pathname==='/'&&q('.vc-login').hash==='#dang-nhap','Login target')
    check(q('a[download]').search==='','Download tracking')
    const input=q('.vc-calc input')
    if(input){
      for(const [amount,expected] of [['610000','Còn phải trả 0 đ'],['610001','Nhập số nguyên'],['200000','410.000 đ']]){
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,amount)
        input.dispatchEvent(new Event('input',{bubbles:true}))
        await wait(()=>q('.vc-calc output').textContent.includes(expected),'Balance '+amount)
      }
    }
    check(posts.length===0,'Calculator sent data')
    q('aside button').click()
    await wait(()=>q('dialog[open] .vc-intake'),'Open callback')
    const form=q('.vc-intake')
    check(q('.vc-close').offsetWidth>=44&&q('.vc-close').offsetHeight>=44,'Close target')
    check([...form.querySelectorAll('label input:not([type=checkbox])')].every(el=>el.offsetHeight>=44),'Contact fields')
    for(const [key,value] of Object.entries({company:'Nhà máy mẫu',contact:'Người thử',email:'abc@example.invalid',phone:'0901234567'}))
      form.elements[key].value=value
    form.elements.consent.click()
    form.requestSubmit()
    await wait(()=>q('.vc-thanks'),'Callback response')
    check(posts.length===1&&posts[0].source===source&&posts[0].interest==='Demo','Source missing')
    check(!JSON.stringify(posts[0]).includes('private'),'Extra tracking data')
  }
  check(!errors.length,'Rendering '+errors[0])
}

test('khách Google và Chợ Dev đọc bài, thử tính và đăng ký đúng nguồn trên 9 kích thước',async t=>{
  const server=await browserServer('('+exercise.toString()+')().then(()=>parent.document.body.dataset.test="passed",e=>parent.document.body.dataset.test=e.message)')
  t.after(server.close)
  for(const [i,path] of pages.entries()){
    const tag=i===2?'chodev':'google'
    await checkBrowser(server,'page='+path+'&width=390&height=844&utm_source='+tag+'&gclid=private','1440,960')
  }
})
