import {test} from 'node:test'
import ExcelJS from 'exceljs'
import {browserServer,checkBrowser} from './browser.mjs'
import {fixture} from './workspace.fixture.mjs'

async function scenario(sheet){
  const role=new URLSearchParams(location.search).get('role')
  const q=selector=>document.querySelector(selector)
  const click=(container,label)=>{
    const target=[...document.querySelectorAll(container+' button:not(:disabled)')].find(el=>
      el.getClientRects().length&&el.textContent.trim()===label)
    if(!target)throw Error('Missing button '+label)
    target.click()
  }
  async function wait(check,label,attempts=120){
    for(let i=0;i<attempts;i++){
      if(check())return
      await new Promise(resolve=>setTimeout(resolve,10))
    }
    throw Error('Timed out on '+label+' (current '+q('.desktop-rail [aria-current]')?.textContent+', dialog '+!!q('dialog')+', busy '+!!q('.desktop-rail button:disabled')+')')
  }
  const issues=[]
  function viewport(w,h){
    frameElement.width=w
    frameElement.height=h
    if(innerWidth!==w)throw Error('Viewport '+innerWidth+' instead of '+w)
  }
  function checkControls(page,w){
    const groups='.meta,.mapping,.tools,.run-actions,.grid .line,.admin .record,.admin form:has([name=workRole]),.payable-filters,.cost-filters,.billing-terms'
    for(const row of document.querySelectorAll(groups)){
      const controls=row.querySelectorAll('select,input:not(.search input),.search,button')
      const boxes=[...controls].map(el=>el.getBoundingClientRect()).filter(r=>r.width)
      for(const [i,box] of boxes.entries()){
        if(box.height<44)issues.push(page+' '+w+' '+row.className+' height '+box.height)
        for(const other of boxes.slice(0,i)){
          if(box.bottom<=other.top||other.bottom<=box.top)continue
          if(Math.abs(box.top-other.top)>1||Math.abs(box.height-other.height)>1)
            issues.push(page+' '+w+' misaligned '+row.className+' controls')
        }
      }
    }
  }
  function layouts(page){
    if(!q('footer')?.textContent.includes('LÊ VĂN TÚC'))throw Error(page+' footer')
    if(role==='guest'){
      const link=q('.signin-help .admin-contact')
      const gmail=new URL(link.href),email=new URL(q('.support-email').href)
      const params=gmail.searchParams
      if(gmail.origin!=='https://mail.google.com'||gmail.pathname!=='/mail/'||params.get('view')!=='cm'||
        params.get('to')!=='leduc2103@gmail.com'||params.get('su')!=='VendorCheck – Yêu cầu hỗ trợ'||
        params.size!==4||params.get('fs')!=='1'||link.target!=='_blank'||!link.relList.contains('noreferrer')||
        email.protocol!=='mailto:'||email.pathname!==params.get('to')||email.searchParams.size!==1||
        email.searchParams.get('subject')!==params.get('su'))throw Error('Support link on '+page)
    }
    for(const [w,h] of [[320,640],[360,800],[375,812],[390,844],[430,932],[667,375],[760,960],
      [768,1024],[820,1180],[1024,768],[1100,900],[1180,820],[1280,720],[1440,960],[1920,1080]]){
      viewport(w,h)
      checkControls(page,w)
      const [factory,vendor]=[...document.querySelectorAll('.mapping')].map(el=>el.querySelector('select').getBoundingClientRect())
      if(vendor&&factory.right<=vendor.left&&Math.abs(factory.top-vendor.top)>1)
        issues.push(page+' '+w+' Excel columns misaligned')
      const root=document.documentElement
      if(root.scrollWidth>root.clientWidth+1){
        const culprit=[...document.querySelectorAll('main *')].find(el=>el.getBoundingClientRect().right>root.clientWidth+2&&!el.closest('.scroll,.payable-table-wrap'))
        issues.push(page+' '+w+' overflow '+(root.scrollWidth-root.clientWidth)+' '+culprit?.tagName+'.'+culprit?.className)
      }
      if(role==='guest'){
        const cover=q('.auth-cover').getBoundingClientRect(),panel=q('.auth-panel').getBoundingClientRect()
        const footer=q('footer').getBoundingClientRect()
        const fields=[...document.querySelectorAll('.auth form label>span,.auth form .primary')].filter(el=>el.offsetWidth)
        const methods=[...document.querySelectorAll('.otp-methods button')]
        if(fields.some(el=>el.offsetHeight<44||el.offsetHeight!==fields[0].offsetHeight)||
          methods.some(el=>el.offsetHeight<44||el.offsetWidth!==methods[0].offsetWidth))
          issues.push(page+' '+w+' auth control size')
        if(cover.left!==0||q('.auth-cover').offsetTop!==0||Math.abs(panel.right-root.clientWidth)>1||
          (w>760?Math.abs(cover.right-panel.left)>1||Math.abs(cover.bottom-footer.bottom)>1:
          Math.abs(cover.bottom-panel.top)>1||Math.abs(cover.right-root.clientWidth)>1)||
          footer.bottom+scrollY<h-1)issues.push(page+' '+w+' layout gap')
        if(page==='login'&&h>=640&&root.scrollHeight>h+1)issues.push('login '+w+' extra height '+(root.scrollHeight-h))
      }else if(q('.renewal')){
        if(q('.desktop-rail,.mobile-nav,.home-metrics'))throw Error('Expired business access')
        continue
      }else if(q('.work-area').clientWidth!==q('main').offsetWidth)issues.push(page+' '+w+' limited width')
      if(role!=='guest'&&w<=760){
        const nav=q('.mobile-nav').getBoundingClientRect()
        if(nav.height<44||Math.abs(nav.bottom-h)>1)issues.push(page+' mobile navigation '+w)
        const icons=[...document.querySelectorAll('.mobile-nav button svg')].map(el=>el.getBoundingClientRect().top)
        if(Math.max(...icons)-Math.min(...icons)>1)issues.push(page+' mobile icons '+w)
      }
      if(role!=='guest'&&w>760&&!q('.desktop-rail').offsetWidth)issues.push(page+' sidebar '+w)
    }
    viewport(375,812)
  }
  async function visit(name){
    q('.mobile-menu').click()
    await wait(()=>q('dialog[open]'),'open menu')
    if(!q('dialog .rail-account')?.textContent.includes('@example.invalid'))throw Error('Account in menu')
    click('dialog',name)
    await wait(()=>!q('dialog')&&q('.desktop-rail [aria-current]')?.textContent===name&&!q('.desktop-rail button:disabled'),name)
    await new Promise(resolve=>setTimeout(resolve,40))
    layouts(name)
  }
  // Static HTML has a footer before the app has bound event handlers.
  await wait(()=>window.sessionChecked&&q('footer')&&!q('.desktop-rail button:disabled')&&(role==='guest'||!q('.vc-landing')),'start')
  await wait(()=>document.images.length&&[...document.images].every(i=>i.complete&&i.naturalWidth>0),'brand image')
  async function purchase(expired){
    await wait(()=>q('.offers'),'billing offers')
    layouts('Bảng giá')
    const params=new URLSearchParams(location.search)
    if(params.has('disabled')){
      if(!q('.billing-hint .admin-contact')||q('.offers button:enabled,.qr-checkout')||window.writes.length)
        throw Error('QR must be unavailable before configuration')
      return
    }
    if(params.has('upgrade')){
      let confirmation=''
      window.confirm=message=>{confirmation=message;return true}
      if(!q('.offers article:first-child button:enabled')?.textContent.includes('Gia hạn Basic'))throw Error('Basic renewal')
      q('.offers article:last-child button').scrollIntoView({block:'center'})
      click('.offers','Nâng cấp lên Pro')
      await wait(()=>q('.qr-side svg[width="242"]'),'upgrade QR')
      const qr=q('.qr-side svg[width="242"]').getBoundingClientRect()
      if(qr.top<0||qr.bottom>q('.mobile-nav').getBoundingClientRect().top)throw Error('Upgrade QR off screen')
      const order=window.writes.find(x=>x.url==='subscriptions/orders')?.data
      if(order?.plan!=='Pro'||order.months!==1||order.amount!==100000||!confirmation.includes('31/07/2027')||
        !q('.qr-info').textContent.includes('100.000')||!q('.subscription-summary h2').textContent.includes('Basic')||
        q('.payment-success'))throw Error('Pro upgrade quote or pending state')
      q('.qr-info .buttons').scrollIntoView({block:'center'})
      window.paid=true
      await wait(()=>q('.payment-success')?.textContent.includes('Gói Pro')&&q('.rail-plan')?.textContent.includes('Gói Pro'),'active Pro')
      if(q('.payment-success').getBoundingClientRect().bottom<=0)throw Error('Payment confirmation off screen')
      if(q('.qr-checkout')||!q('.offers').textContent.includes('Gia hạn Pro')||!q('.offers article:first-child .admin-contact')||
        !q('.subscription-summary').textContent.includes('31/07/2027'))throw Error('Active Pro, renewal and downgrade')
      return
    }
    if(!q('.offers article:first-child .admin-contact')&&!q('.offers article:first-child button:disabled'))throw Error('Unpriced plan')
    window.confirm=()=>true
    click('.billing-terms','3 tháng')
    await wait(()=>q('.offers').textContent.includes('300.000'),'3 months')
    click('.offers','Gia hạn Pro')
    await wait(()=>q('.qr-side svg[width="242"]'),'local QR')
    if(!q('.qr-info').textContent.includes('VCK0123456789ABCDEF')||q('.qr-side img'))throw Error('Bank transfer')
    if(!q('.qr-info [role=status]')?.textContent.includes('Đang chờ SePay')||q('.payment-success'))throw Error('Pending status')
    layouts('QR')
    if(params.has('manual')){
      click('.qr-info','Kiểm tra giao dịch')
      await wait(()=>q('.payment-success'),'API reconciliation')
      if(window.checks!==1||q('.qr-checkout'))throw Error('Unexpected API checks')
      return
    }
    if(params.has('auto')){
      const resume=params.has('resume')
      await wait(()=>window.checks===1,'first automatic lookup',600)
      if(!resume){
        await new Promise(resolve=>setTimeout(resolve,1000))
        click('.qr-info','Kiểm tra giao dịch')
        Object.defineProperty(document,'hidden',{value:true,configurable:true})
        document.dispatchEvent(new Event('visibilitychange'))
        await new Promise(resolve=>setTimeout(resolve,500))
        delete document.hidden
        document.dispatchEvent(new Event('visibilitychange'))
        window.dispatchEvent(new Event('focus'))
        click('.qr-info','Kiểm tra giao dịch')
      }
      await wait(()=>q('.payment-success'),'next automatic lookup',350)
      const [first,second]=window.checkTimes
      if(window.checks!==2||q('.qr-checkout')||Math.abs(first-(resume?1200:5000))>250||
        Math.abs(second-first-(resume?700:3000))>250)throw Error('Unexpected schedule '+window.checkTimes)
      return
    }
    if(!expired){
      click('.qr-info','Hủy đơn chưa chuyển')
      await wait(()=>q('.offers')&&q('.order-history').textContent.includes('Đã hủy'),'cancel order')
      click('.offers','Gia hạn Pro')
      await wait(()=>q('.qr-checkout'),'second order')
      const notified=performance.now()
      window.paid=true
      await wait(()=>q('.payment-success'),'automatic success after notification',310)
      if(!window.watches||window.checks)throw Error('Missing watch or unexpected API call')
      if(!params.has('offlineWatch')&&performance.now()-notified>=1000)throw Error('Slow realtime display')
      const checkPaid=()=>{
        const text=q('.payment-success')?.textContent
        if(!text?.includes('Thanh toán thành công')||!text.includes('300.000')||!text.includes('31/07/2027')||
          q('.qr-checkout')||!q('.order-history').textContent.includes('Đã thanh toán'))throw Error('Paid checkout')
      }
      checkPaid()
      layouts('Thanh toán thành công')
      await visit('Lịch sử')
      await visit('Gói dịch vụ')
      await wait(()=>q('.payment-success'),'reopen recently paid order')
      checkPaid()
      window.paid=false
      click('.billing-terms','3 tháng')
      await wait(()=>q('.offers').textContent.includes('300.000'),'3 months after payment')
      click('.offers','Gia hạn Pro')
      await wait(()=>q('.qr-checkout'),'next order')
      window.review=true
      window.dispatchEvent(new Event('focus'))
      await wait(()=>q('.subscriptions [role=alert]')?.textContent.includes('đối chiếu'),'review on return')
      if(q('.payment-success,.qr-checkout,.offers button:enabled'))throw Error('Review must not show payment success or allow another payment')
      layouts('Đơn cần đối chiếu')
      return
    }
    window.paid=true
    document.dispatchEvent(new Event('visibilitychange'))
    await wait(()=>q('.home-metrics')&&!q('.renewal'),'restored access')
    if(!document.body.textContent.includes('Đã gia hạn thành công'))throw Error('Renewal notice')
  }
  if(q('.renewal')){
    await purchase(true)
  }else if(role==='guest'){
    if(!q('.vc-landing')||q('.auth')||q('.vc-plans').textContent.includes('10.000'))throw Error('Public landing')
    for(const [w,h] of [[320,640],[360,800],[375,812],[390,844],[430,932],[667,375],[760,960],[768,1024],[820,1180],[900,1024],[901,700],[1024,768],[1280,720],[1440,960],[1920,1080]]){
      viewport(w,h)
      if(document.documentElement.scrollWidth>w+1||getComputedStyle(q('.vc-copy h1 em')).fontSize!==getComputedStyle(q('.vc-copy h1')).fontSize)
        throw Error('Landing overflow or heading at '+w)
    }
    viewport(375,812)
    q('.vc-menu').click()
    await wait(()=>q('.vc-mast nav.is-open'),'open navigation')
    q('.vc-mast nav a').click()
    await wait(()=>!q('.vc-mast nav.is-open'),'close navigation')
    q('button.vc-grid-row').click()
    await wait(()=>q('.vc-insight').textContent.includes('CT01'),'sample rows')
    click('.vc-ctas','Xem video demo')
    await wait(()=>q('dialog[open] video[controls]'),'video')
    const demo=q('dialog video')
    await wait(()=>demo.readyState>=1||demo.error,'demo metadata',350)
    if(demo.error||demo.videoWidth!==1280||demo.videoHeight!==720||Math.abs(demo.duration-24)>0.1)
      throw Error('Invalid demo video')
    q('.vc-close').click()
    await wait(()=>!q('dialog'),'close video')
    for(const [text,title] of [['Nhận báo giá Basic','Báo giá Basic'],['Nhận báo giá Pro','Báo giá Pro']]){
      click('.vc-plans',text)
      await wait(()=>q('dialog[open] h2')?.textContent===title,'quote '+title)
      q('.vc-close').click()
      await wait(()=>!q('dialog'),'close quote')
    }
    q('a[href="#bao-mat"]').click()
    await wait(()=>q('dialog[open] .vc-policy')?.textContent.includes('90 ngày'),'privacy')
    q('.vc-close').click()
    await wait(()=>!q('dialog'),'close privacy')
    history.replaceState(null,'',location.pathname+location.search+'&utm_source=facebook')
    click('.vc-ctas','Dùng thử 14 ngày')
    await wait(()=>q('dialog[open] .vc-intake'),'trial')
    const intake=q('.vc-intake')
    for(const [key,value] of Object.entries({company:'Nhà máy thử',contact:'Khách mẫu',email:'abc@example.invalid',phone:'0901234567'}))
      intake.elements[key].value=value
    if(intake.checkValidity()||intake.elements.consent.checked)throw Error('Consent required')
    intake.elements.consent.click()
    click('.vc-intake','Gửi yêu cầu')
    await wait(()=>q('.vc-intake [role=alert]'),'rate limit')
    click('.vc-intake','Gửi yêu cầu')
    await wait(()=>q('.vc-thanks'),'trial sent')
    const body=window.writes.at(-1).data
    if(body.source!=='facebook'||body.interest!=='Trial'||body.phone!=='+84901234567'||!body.consent)throw Error('Invalid form')
    click('.vc-thanks','Đóng')
    q('.vc-login').click()
    await wait(()=>q('.auth form'),'open login')
    layouts('login')
    if(!q('input[autocomplete=username]')||!q('input[autocomplete=current-password]'))throw Error('Login')
    const form=q('.auth form')
    form.elements.email.value='demo@example.invalid'
    form.elements.password.value='temporary-example'
    click('form','Đăng nhập')
    await wait(()=>q('.auth-error')?.textContent.includes('giới hạn đăng nhập'),'login cooldown')
    if(!q('form .primary').disabled||!q('.auth-error').textContent.includes('1 giây'))throw Error('Retry-After')
    await wait(()=>!q('form .primary').disabled&&!q('.auth-error'),'login retry',300)
    click('form','Đăng nhập')
    await wait(()=>form.elements.newPassword,'first sign-in')
    layouts('Đặt mật khẩu')
    form.elements.newPassword.value=form.elements.confirm.value='new-password-example'
    click('form','Tiếp tục')
    await wait(()=>q('.otp-methods button'),'OTP methods')
    layouts('Chọn kênh')
    q('.otp-methods button').click()
    await wait(()=>q('input[autocomplete=one-time-code]'),'code entry')
    layouts('Nhập mã')
    click('form','Quay lại đăng nhập')
    await wait(()=>!form.elements.code&&!form.elements.newPassword,'cancel OTP')
  }else if(role==='Admin'){
    // The navigation can render before the asynchronous dashboard request completes.
    await wait(()=>q('.trial-notice:enabled')?.textContent.includes('1 yêu cầu'),'new enquiry count')
    layouts('Doanh nghiệp')
    q('.trial-notice').click()
    await wait(()=>q('.trial-inbox article h2'),'admin enquiries')
    layouts('Khách tiềm năng')
    click('.trial-inbox','Đánh dấu đã liên hệ')
    await wait(()=>q('.trial-inbox article h2')?.parentElement.textContent.includes('Đã liên hệ'),'contacted')
    window.confirm=()=>true
    click('.trial-inbox','Duyệt và cấp Trial')
    await wait(()=>q('.issued')&&q('.desktop-rail [aria-current]').textContent==='Tài khoản','granted trial')
    click('.issued','Đã lưu, đóng')
    for(const name of ['Tài khoản','Nhà thầu','Đối soát','Nhật ký','Lưu trữ','Chi phí','Hợp đồng','Công nợ'])await visit(name)
    if(!q('.payable-detail')||q('.reminder-settings')||q('.payable-forms'))throw Error('Admin permissions')
    await visit('Gói dịch vụ')
    await wait(()=>q('.billing-guide'),'admin prices')
    if(!q('.billing-guide').textContent.includes('Chưa mở QR'))throw Error('Setup status')
    q('.billing-guide summary').click()
    layouts('Cấu hình SePay')
    q('[aria-label="Chỉnh giá Basic 3 tháng"]').click()
    await wait(()=>q('.price-editor input'),'price editor')
    layouts('Sửa giá')
    const field=q('.price-editor input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'390000')
    field.dispatchEvent(new Event('input',{bubbles:true}))
    window.confirm=()=>true
    await wait(()=>q('.price-editor .primary:enabled'),'valid price')
    click('.price-editor','Lưu giá')
    await wait(()=>q('.plans').textContent.includes('390.000'),'new price')
    if(window.writes.at(-1).data.months!==3||window.writes.at(-1).data.amount!==390000)throw Error('Updated price')
  }else{
    await wait(()=>q('.home-metrics'),'overview')
    layouts('Tổng quan')
    const preparing=role==='Owner'||role==='Reconciler'
    const nav=q('.desktop-rail').textContent
    if(nav.includes('Nhập dữ liệu')!==preparing||nav.includes('Hợp đồng')!==(role==='Owner'))throw Error('Role menu')
    if(role==='Reconciler'){
      if(q('.balance')||q('.row-money'))throw Error('Reconciliation summary')
      click('.mobile-nav','Nhập dữ liệu')
      await wait(()=>q('.upload')&&!q('.desktop-rail button:disabled'),'input')
      layouts('Nhập dữ liệu')
      click('main','Thử dữ liệu mẫu')
      await wait(()=>q('.overview'),'demo')
      layouts('Kết quả')
      await visit('Chi tiết')
      await visit('Nhập dữ liệu')
      if(q('.meta select').disabled||q('.meta input').value||q('.mapping'))throw Error('Demo files mixed with actual input')
      const bytes=Uint8Array.from(atob(sheet),c=>c.charCodeAt(0))
      for(const [index,input] of document.querySelectorAll('.upload input').entries()){
        const files=new DataTransfer()
        const name=index?'Bảng kê.xlsx':'Bảng tổng hợp chấm công theo ca của toàn bộ nhân viên nhà máy đã được kiểm tra và xác nhận.xlsx'
        files.items.add(new File([bytes],name))
        input.files=files.files
        input.dispatchEvent(new Event('change',{bubbles:true}))
        await wait(()=>document.querySelectorAll('.mapping').length===index+1&&!input.disabled,'read Excel '+index)
      }
      layouts('Ghép cột')
      if(!q('.actions .primary').disabled)throw Error('Missing vendor and period')
      const vendor=q('.meta select'),month=q('.meta input')
      vendor.selectedIndex=1
      vendor.dispatchEvent(new Event('change',{bubbles:true}))
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(month,'2026-12')
      month.dispatchEvent(new Event('input',{bubbles:true}))
      await wait(()=>!q('.actions .primary').disabled,'valid Excel')
      const column=q('.mapping select')
      column.value='1'
      column.dispatchEvent(new Event('change',{bubbles:true}))
      await wait(()=>q('.upload-error')&&q('.actions .primary').disabled,'duplicate column')
      let asked=false
      window.confirm=()=>{asked=true;return false}
      click('.actions','Làm mới')
      if(!asked||!q('.mapping')||window.writes.length)throw Error('Discarded a draft')
      window.confirm=()=>true
      column.value='0'
      column.dispatchEvent(new Event('change',{bubbles:true}))
      await wait(()=>!q('.actions .primary').disabled,'corrected column')
      click('.actions','Đối soát và lưu')
      await wait(()=>q('main aside[role=alert]')?.textContent.includes('Chưa nhận được kết quả lưu'),'lost save reply')
      click('.actions','Đối soát và lưu')
      await wait(()=>q('main aside[role=alert]')?.textContent.includes('đã có phiên mới'),'conflicting save')
      if(window.writes.length!==2||window.writes.some(r=>r.expected!=='00000000-0000-0000-0000-000000000000')||
        !q('.mapping'))throw Error('Unexpected retry')
      click('.actions','Làm mới')
      await wait(()=>!q('.mapping'),'discard draft')
    }else{
      const filter=role==='Accountant'?'Chưa đặt hạn':'Chờ bạn duyệt'
      const metric=[...document.querySelectorAll('.home-metrics button')].find(b=>b.textContent.includes(filter))
      if(!metric||metric.querySelector('strong').textContent!=='1')throw Error(filter)
      metric.click()
      await wait(()=>document.querySelectorAll('.work-row').length===1,'filter')
      q('.work-row').click()
      if(role==='Accountant'){
        await wait(()=>q('.payable-detail input[name=dueDate]'),'missing deadline')
        if(!q('.payable-detail h2').textContent.includes('NT-05'))throw Error('Wrong payable')
        layouts('Chi tiết công nợ')
      }else{
        await wait(()=>q('.deadline-warning'),'approval warning')
        if(!q('.approval-panel h2').textContent.includes('NT-01'))throw Error('Wrong approval')
        layouts('Duyệt')
        let message=''
        window.confirm=s=>{message=s;return false}
        click('.approval-panel','Duyệt và khóa kỳ')
        if(!message.includes('không được nhắc qua email')||window.writes.length)throw Error('Cancel approval')
        window.confirm=()=>true
        click('.approval-panel','Duyệt và khóa kỳ')
        await wait(()=>window.writes.length===1&&!q('.desktop-rail button:disabled'),'approve')
        if(window.writes[0].data.action!=='approve'||window.writes[0].data.dueDate)throw Error('Optional due date')
      }
    }
    await visit('Lịch sử')
    await visit('Chi phí')
    if(role==='Owner')await visit('Hợp đồng')
    await visit('Công nợ')
    if(!!q('.reminder-settings')!==(role!=='Reconciler'))throw Error('Reminder permissions')
    await visit('Phê duyệt')
    if(nav.includes('Gói dịch vụ')!==(role==='Owner'))throw Error('Billing permissions')
    if(role==='Owner'){await visit('Gói dịch vụ');await purchase(false)}
  }
  if(issues.length)throw Error(issues.slice(0,12).join(' / '))
}

test('giao diện VendorCheck theo vai trò tại 15 kích thước',async t=>{
  const book=new ExcelJS.Workbook()
  book.addWorksheet('Demo').addRows([['Mã nhân viên','Giờ thường','Giờ tăng ca'],['NV01',160,8]])
  const sheet=(await book.xlsx.writeBuffer()).toString('base64')
  const script='('+fixture.toString()+')();('+scenario.toString()+')('+JSON.stringify(sheet)+').then(()=>parent.document.body.dataset.test="passed",e=>parent.document.body.dataset.test=e.message)'
  const server=await browserServer(script)
  t.after(server.close)
  for(const role of ['guest','Owner','Reconciler','Accountant','Manager','Admin','Owner&expired=1','Owner&expired=1&disabled=1','Owner&upgrade=1','Owner&manual=1','Owner&auto=1','Owner&auto=1&resume=1','Owner&offlineWatch=1']){
    await t.test(role,()=>checkBrowser(server,'width=390&height=844&long=1&role='+role,'1440,960'))
  }
})
