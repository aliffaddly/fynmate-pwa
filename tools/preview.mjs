import {readFileSync,writeFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {createServer} from 'node:http'

// Package the same local UI and ledger as a disposable, isolated fixture without OAuth or network access.
const read=f=>readFileSync(f,'utf8')
const js=['../supabase/functions/magic-capture/vocabulary','ledger','store','repeat','files','locale','views','workflows','language','quick','quickPanel','club','capture','motion','workspace'].map(name=>stripTypeScriptTypes(read(`src/${name}.ts`).replace(/^import .*$/gm,'').replace(/^export /gm,''))).join('\n;\n')
function seedClub(b){
  const d=today(),month=d.slice(0,7)
  const start=new Date(d+'T12:00:00')
  const before=offset=>{const day=new Date(start);day.setDate(start.getDate()-offset);return today(day)}
  for(const [kind,name,amount,cat,wallet,day] of [
    ['in','Gaji bulan ini',4850000,'Gaji',0,month+'-01'],
    ['out','Belanja mingguan',312500,'Belanja',1,month+'-01'],
    ...[58000,34000,67000,48000,42000].map((n,i)=>['out','Makan siang',n,'Makanan & Minuman',0,before(6-i)]),
    ['out','Ojek ke kantor',28000,'Transportasi',0,d],['out','Kopi susu',25000,'Makanan & Minuman',0,d]
  ])b=save(b,makeEntry(b,kind,String(amount),day,kind+':'+cat,name,b.wallets[wallet].id))
  b=putBudget(b,month,'out:Makanan & Minuman',750000)
  return {...b,undo:null,pending:[]}
}
const club=process.argv.includes('--club')
const code=`const icons=${read('src/icons.json')};\n${js}\nmount(document.querySelector('#root'),null,${club?'true,'+seedClub.toString():process.argv.includes('--sample')})`
const doc=read('index.html').replace(/<link rel="manifest".*$/m,'').replace('Buku kas','Demo lokal')
  .replace('</head>',()=>`<style>${read('src/style.css')}\n${read('src/club.css')}</style></head>`)
  .replace('<script type="module" src="/src/main.tsx"></script>',()=>`<script type="module">${code}</script>`)
  .replace(/\/(logo.svg|receipt.svg|font[01].ttf)/g,(_,file)=>`data:${file.endsWith('ttf')?'font/ttf':'image/svg+xml'};base64,${readFileSync('public/'+file).toString('base64')}`)
  .replace('</body>',()=>`<template>${read('public/licenses.txt').replaceAll('<','&lt;')}</template></body>`)
const output=process.argv.slice(2).find(arg=>!arg.startsWith('--'))
if(output)writeFileSync(output,doc)
else createServer((req,res)=>{
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',"Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'"})
  res.end(doc)
}).listen(4174,'127.0.0.1',()=>console.log('Demo only: http://127.0.0.1:4174'))
