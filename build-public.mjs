// Render the same public components that React hydrates in the browser.
// No backend, user session, environment files or external requests are needed.
import {readFileSync,writeFileSync} from 'node:fs'
import {createElement} from 'react'
import {renderToString} from 'react-dom/server'
import {runnerImport} from 'vite'

const {module:{Landing,guides}}=await runnerImport('./frontend/Landing.tsx',{
  configFile:false,envDir:false,publicDir:false
})
const template=readFileSync('dist/index.html','utf8')
const logo=template.match(/<link rel="icon"[^>]* href="([^"]+)"/)?.[1]
const origin=template.match(/<link rel="canonical" href="(https:\/\/[^/]+)\/"/)?.[1]
if(!logo||!origin||!template.includes('<div id="root"></div>'))throw Error('Missing public HTML template')
const site={'@type':'WebSite','@id':origin+'/#website',url:origin+'/',name:'VendorCheck',inLanguage:'vi'}
const escape=str=>str.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;')
for(const guide of [undefined,...guides]){
  let page=template
  let schema=site
  if(guide){
    const url=origin+guide.path
    const title=escape(guide.title+' | VendorCheck')
    const description=escape(guide.description)
    page=page.replace(/<title>.*?<\/title>/,'<title>'+title+'</title>')
      .replace(/<meta name="description"[^>]+>/,'<meta name="description" content="'+description+'">')
      .replace(/<link rel="canonical"[^>]+>/,'<link rel="canonical" href="'+url+'">')
      .replace(/<meta property="og:type"[^>]+>/,'<meta property="og:type" content="article">')
      .replace(/<meta property="og:url"[^>]+>/,'<meta property="og:url" content="'+url+'">')
      .replace(/<meta property="og:title"[^>]+>/,'<meta property="og:title" content="'+title+'">')
      .replace(/<meta property="og:description"[^>]+>/,'<meta property="og:description" content="'+description+'">')
    schema={'@type':'Article',headline:guide.title,description:guide.description,inLanguage:'vi',url,
      mainEntityOfPage:url,isPartOf:{'@id':site['@id']},image:origin+'/vendorcheck-share.png',
      author:{'@type':'Organization',name:'VendorCheck',url:site.url}}
  }
  const ld=JSON.stringify({'@context':'https://schema.org',...schema}).replaceAll('<','\\u003c')
  const content=renderToString(createElement(Landing,{guide,logo}))
  page=page.replace('</head>',()=>'<script type="application/ld+json">'+ld+'</script>\n</head>')
    .replace('<div id="root"></div>',()=>'<div id="root">'+content+'</div>')
  writeFileSync('dist'+(guide?.path??'/index.html'),page)
}
console.log('Rendered VendorCheck home and '+guides.length+' public guides')
