import {spawn, spawnSync} from 'node:child_process'
import {randomBytes, X509Certificate} from 'node:crypto'
import {existsSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {createServer} from 'vite'

const powerShell = ['-NoProfile','-NonInteractive','-File']
const origin = 'https://127.0.0.1:5187'
const backend = 'https://127.0.0.1:5189'
const publicFiles=new Set(['/vendorcheck-demo.mp4','/vendorcheck-share.png','/sitemap.xml','/robots.txt',
  '/mau-doi-soat-bang-cong.xlsx','/mau-cong-no-nha-thau.xlsx'])
const publicGuides=new Set(['/doi-soat-bang-cong-excel.html','/theo-doi-cong-no-nha-thau.html'])
const staticPath = /^\/(?:index\.html|@vite\/(?:client|env)|frontend\/vendorcheck\.svg|frontend\/[\w-]+\.(?:tsx?|css)|node_modules\/(?:vite\/dist\/client\/(?:env|client)\.mjs|\.vite\/deps\/[\w.-]+\.js(?:\.map)?))?$/

function developmentTls() {
  const passphrase = randomBytes(32).toString('hex')
  const data = spawnSync('powershell.exe', [...powerShell,'backend/https.ps1'], {
    windowsHide:true, input:passphrase+'\n', encoding:'utf8', stdio:['pipe','pipe','inherit']
  })
  if (data.status !== 0) throw Error('Không đọc được chứng chỉ HTTPS. Kiểm tra dotnet dev-certs https --check --trust.')
  const [raw,bundle] = data.stdout.trim().split(/\r?\n/)
  const cert = new X509Certificate(Buffer.from(raw,'base64'))
  if (!cert.checkIP('127.0.0.1')) throw Error('Cần chứng chỉ localhost của .NET 10 có địa chỉ 127.0.0.1.')
  return {https:{pfx:Buffer.from(bundle,'base64'),passphrase}, ca:cert.toString()}
}

const tls = developmentTls()
const web = await createServer({
  publicDir: 'public/marketing',
  optimizeDeps: {entries:['index.html']},
  plugins: [{
    name:'vendorcheck-local',
    configureServer(server) {
      server.middlewares.use((req,res,next) => {
        const path = req.url.split('?')[0]
        const host = req.headers[':authority'] ?? req.headers.host
        if (host !== '127.0.0.1:5187' || (req.headers.origin && req.headers.origin !== origin) ||
            (!path.startsWith('/api/') && !staticPath.test(path) && !publicFiles.has(path) && !publicGuides.has(path))) {
          res.statusCode=404
          return res.end()
        }
        if(publicGuides.has(path))req.url='/index.html'+req.url.slice(path.length)
        res.setHeader('X-Content-Type-Options','nosniff')
        res.setHeader('Referrer-Policy','no-referrer')
        res.setHeader('Cross-Origin-Resource-Policy','same-origin')
        res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' wss://127.0.0.1:5187; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
        next()
      })
    }
  }],
  server: {
    host: '127.0.0.1', port: 5187, strictPort: true,
    https: tls.https, cors: false,
    open: process.argv.includes('--open'),
    proxy: { '^/api/': { target: backend, ca:tls.ca, secure:true, followRedirects:false } },
    fs: {deny: ['.env', '.env.*', '*.{crt,pem,pfx,key,pgpass,dpapi}', '**/.git/**', '**/backend/**', '**/tests/**', '**/.agents/**']},
    watch: {ignored: ['**/backend/**','**/tests/**','**/*-main/**','**/.agents/**']}
  }
})

function backup() {
  const job = spawn('powershell.exe', [...powerShell,'backend/backup.ps1','daily'], {windowsHide:true,stdio:'inherit'})
  job.on('error', error=>console.warn('Không khởi động được sao lưu.',error.message))
  job.on('exit', code=>{if (code) console.warn('Sao lưu thất bại. Kiểm tra nhật ký và dung lượng ổ đĩa.')})
}

let api
function startApi() {
  if (process.platform === 'win32' && process.env.LOCALAPPDATA &&
      existsSync(join(process.env.LOCALAPPDATA, 'VendorCheck', 'pgdata', 'PG_VERSION'))) {
    const db = spawnSync('powershell.exe',[...powerShell,'backend/local-db.ps1','start'],{windowsHide:true,stdio:'inherit'})
    if (db.status !== 0) console.warn('PostgreSQL chưa sẵn sàng. Cần mở PostgreSQL để đăng nhập.')
    else if (!process.env.VC_TEST_DATABASE) {
      backup()
      setInterval(backup,60*60*1000).unref()
    }
  }
  const portable = join(homedir(), 'tools', 'dotnet', 'dotnet.exe')
  const dotnet = existsSync(portable) ? portable : 'dotnet'
  const env = {...process.env, DOTNET_CLI_TELEMETRY_OPTOUT:'1', DOTNET_GENERATE_ASPNET_CERTIFICATE:'false'}
  const build = spawnSync(dotnet, ['build', 'backend/VendorCheck.Api.csproj', '--nologo'], {stdio:'inherit', env})
  if (build.status !== 0) {
    console.warn('Chưa build được API. Kiểm tra .NET SDK 10. Cần có API để đăng nhập.')
    return
  }
  // Start the DLL directly so this process owns the API lifetime.
  api = spawn(dotnet, ['bin/Debug/net10.0/VendorCheck.Api.dll'], {cwd:'backend', stdio:'inherit', env})
  api.on('error', error=>console.warn('Không mở được API:', error.message))
  api.on('exit', code=>{
    if (code && !api.killed) console.warn('API đã dừng. Mở lại start.bat sau khi dừng Vite để đăng nhập.')
  })
}

process.on('exit', ()=>{ if (api?.exitCode===null) api.kill() })
for (const signal of ['SIGINT','SIGTERM']) {
  process.once(signal, async ()=>{ await web.close(); process.exit(0) })
}
if (!process.argv.includes('--frontend-only')) startApi()
await web.listen()
web.printUrls()
