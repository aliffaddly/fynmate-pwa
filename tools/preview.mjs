import {readFileSync,writeFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {createServer} from 'node:http'

// Package the same local UI and ledger as a disposable, isolated fixture without OAuth or network access.
const read=f=>readFileSync(f,'utf8')
const js=['ledger','store','repeat','files','locale','views','workflows','quick-entry','workspace'].map(name=>stripTypeScriptTypes(read(`src/${name}.ts`).replace(/^import .*$/gm,'').replace(/^export /gm,''))).join('\n')
const code=`const icons=${read('src/icons.json')};\n${js}\nmount(document.querySelector('#root'),null)`
const doc=read('index.html').replace(/<link rel="manifest".*$/m,'').replace('Buku kas','Demo lokal')
  .replace('</head>',`<style>${read('src/style.css')}</style></head>`)
  .replace('<script type="module" src="/src/main.tsx"></script>',()=>`<script type="module">${code}</script>`)
  .replace(/\/(logo.svg|receipt.svg|font[01].ttf)/g,(_,file)=>`data:${file.endsWith('ttf')?'font/ttf':'image/svg+xml'};base64,${readFileSync('public/'+file).toString('base64')}`)
  .replace('</body>',()=>`<template>${read('public/licenses.txt').replaceAll('<','&lt;')}</template></body>`)
if(process.argv[2])writeFileSync(process.argv[2],doc)
else createServer((req,res)=>{
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',"Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'"})
  res.end(doc)
}).listen(4174,'127.0.0.1',()=>console.log('Demo only: http://127.0.0.1:4174'))
