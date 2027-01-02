import test from 'node:test'
import assert from 'node:assert/strict'
import {handler} from '../supabase/functions/magic-capture/handler.ts'
import {propose} from '../src/language.ts'
import {quickChange,newQuickRequest} from '../src/quick.ts'
import {empty} from '../src/ledger.ts'
import {capture} from '../src/capture.ts'

const env={GEMINI_API_KEY:'fake',SUPABASE_URL:'https://project.test',SUPABASE_ANON_KEY:'public',FYNMATE_ORIGIN:'http://localhost:4173',FYNMATE_TESTERS:'allowed',FYNMATE_FREE_PROJECT:'confirmed'}
const headers={origin:env.FYNMATE_ORIGIN,authorization:'Bearer private'}
const input={text:'beli ramen 25k via BCA',day:'2027-01-02',wallets:['BCA'],categories:[{name:'Makanan & Minuman',kind:'out'}]}
const req=(args={})=>new Request('https://project.test/functions/v1/magic-capture',{method:'POST',headers,...args,body:args.body??JSON.stringify(input)})
const mock=(google,owner='allowed',settings=env)=>handler(k=>settings[k],async(url,options)=>url.startsWith(env.SUPABASE_URL)?Response.json({id:owner,app_metadata:{provider:'google'}}):google(url,options))
const draft={flow:'out',name:'ramen',amount:25000,date:'2027-01-02',walletIndex:0,categoryIndex:0}
const output=value=>Response.json({status:'completed',steps:[{type:'model_output',content:[{type:'text',text:JSON.stringify(value)}]}]})
const book=()=>({...empty(),wallets:[{name:'BCA',id:'main',opening:50000,archived:false,type:'bank'}]})

test('Gemini: rejects account, origin, body or billing misconfiguration before inference',async()=>{
  let calls=0;const google=()=>{calls++}
  const edge=mock(google)
  assert.equal((await edge(req({headers:{origin:'null'}}))).status,403)
  assert.equal((await edge(req({headers:{origin:headers.origin}}))).status,401)
  assert.equal((await edge(req({body:'kopi via BCA'}))).status,400)
  assert.equal((await mock(google,'other')(req())).status,403)
  assert.equal((await mock(google,'allowed',{...env,FYNMATE_FREE_PROJECT:''})(req())).status,503)
  assert.equal(calls,0)
})
test('Gemini: CORS preflight allows each exact origin in the configured list',async()=>{
  const origins='https://fynmate-pwa-amore4.vercel.app,http://localhost:4173'
  const edge=mock(()=>{},'allowed',{...env,FYNMATE_ORIGIN:origins})
  for(const origin of origins.split(',')){
    const response=await edge(new Request('https://project.test/functions/v1/magic-capture',{method:'OPTIONS',headers:{origin}}))
    assert.equal(response.status,204)
    assert.equal(response.headers.get('access-control-allow-origin'),origin)
  }
  const denied=await edge(new Request('https://project.test/functions/v1/magic-capture',{method:'OPTIONS',headers:{origin:'https://unlisted.example'}}))
  assert.equal(denied.status,403)
  assert.equal(denied.headers.get('access-control-allow-origin'),null)
})
test('Gemini: sends one bounded draft request without auth identity',async()=>{
  let calls=0
  const edge=mock((url,options)=>{
    calls++;assert.match(url,/interactions$/);assert.equal(options.headers.authorization,undefined)
    assert.match(options.body,/beli ramen 25k via BCA/);assert.match(options.body,/Makanan & Minuman/)
    assert.equal(JSON.parse(options.body).store,false)
    return output(draft)
  })
  const result=await edge(req())
  assert.deepEqual(await result.json(),draft)
  assert.equal(calls,1)
})
test('Gemini: malformed output, provider outage, quota and cooldown fail closed',async()=>{
  for(const [reply,status] of [[()=>output({...draft,walletIndex:4}),503],[()=>output({}),503],[()=>new Response(null,{status:429}),429],[()=>{throw Error('private')},503]]){
    const edge=mock(reply),res=await edge(req());assert.equal(res.status,status);assert.equal(await res.text(),'')
    if(status===429)assert.equal(res.headers.get('x-fynmate-reason'),'quota')
    const retry=await edge(req());assert.equal(retry.status,429);assert.equal(retry.headers.get('x-fynmate-reason'),'cooldown')
  }
})
test('Gemini: structured draft uses only an active wallet and matching category',()=>{
  const b=book(),text='beli face mask 23k via BCA',category=b.categories.find(c=>!c.archived&&c.kind==='out')
  const request={...newQuickRequest(b,text),ai:{type:'out',name:'Face mask',amount:23000,date:newQuickRequest(b,text).day,walletId:'main',categoryId:category.id}}
  assert.deepEqual(propose(request,b).entry,{name:'Face mask',type:'out',amount:23000,date:request.ai.date,walletId:'main',category:category.id})
  assert.equal(propose({...request,ai:{...request.ai,walletId:'missing'}},b).state,'correct')
  assert.equal(propose({...request,ai:{...request.ai,categoryId:'missing'}},b).state,'correct')
  assert.equal(propose({...request,ai:{...request.ai,amount:0}},b).state,'correct')
  assert.equal(propose(newQuickRequest(b,'transfer 100k dari BCA ke Jago'),b).title,'Gunakan tombol Transfer di atas.')
})
test('Gemini: automatically drafts unresolved input; only Simpan writes',async()=>{
  const b=book();let resolve,sent
  const field={},slot={setAttribute(){},querySelector(){return true}},dock={classList:{remove(){},add(){},toggle(){}},querySelectorAll(){return []},querySelector(){return slot}}
  const screen={querySelector:s=>s==='#magic'?field:s==='.capture2'?dock:null}
  const view=capture(screen,()=>b,()=>b,input=>{sent=input;return new Promise(r=>resolve=r)})
  const wait=ms=>new Promise(r=>setTimeout(r,ms))
  view.input('beli face');await wait(350);assert.equal(sent,undefined)
  view.input('beli face mask 23k via BCA');await wait(500);assert.equal(sent,undefined);await wait(300)
  assert.equal(sent.text,'beli face mask 23k via BCA');assert.deepEqual(sent.wallets,['BCA'])
  const categoryIndex=sent.categories.findIndex(c=>c.kind==='out')
  resolve({flow:'out',name:'Face mask',amount:23000,date:sent.day,walletIndex:0,categoryIndex})
  await wait(20)
  assert.match(slot.innerHTML,/Face mask/);assert.match(slot.innerHTML,/Gemini/);assert.equal(b.entries.length,0)
  view.edit('amount','0');assert.equal(view.commit(),null);view.edit('amount','27.000')
  const confirmed=view.commit()
  assert.equal(confirmed.ai.name,'Face mask')
  const saved=quickChange(b,confirmed);assert.equal(saved.result.entry.amount,27000)
  assert.equal(quickChange(saved.book,confirmed).book.entries.length,1)
  view.reset()
})
