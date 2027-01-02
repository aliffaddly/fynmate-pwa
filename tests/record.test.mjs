import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {backup,readBackup,snapshotOf} from '../src/files.ts'
import {empty} from '../src/ledger.ts'

const dir=mkdtempSync(join(tmpdir(),'fyn-quick-'))
const path=join(dir,'quick.html')
let html
try{execFileSync(process.execPath,['tools/preview.mjs',path,'--sample']);html=readFileSync(path,'utf8')}
finally{rmSync(dir,{recursive:true})}
const source=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
const script=new vm.Script(source)
const withAccount=new vm.Script(source.replace("mount(document.querySelector('#root'),null,true)","mount(document.querySelector('#root'),cloud)"))
const tick=()=>new Promise(resolve=>setImmediate(resolve))
function demo(){
  const storage=new Map(),prefs=new Map()
  const localStorage={getItem:k=>prefs.get(k),setItem:(k,v)=>prefs.set(k,v),removeItem:k=>prefs.delete(k)}
  let fault=''
  const indexedDB={open(){
    const req={result:{close(){},transaction(){
      let reads=0
      const tx={objectStore:()=>({get(key){
        const read={result:structuredClone(storage.get(key))};reads++
        queueMicrotask(()=>{
          read.onsuccess();if(--reads)return
          const fail=fault;fault='';if(fail)tx.onabort();else tx.oncomplete()
        });return read
      },put(value,key){if(fault!=='before')storage.set(key,structuredClone(value))}})};return tx
    }}}
    queueMicrotask(()=>req.onsuccess());return req
  }}
  const stored=()=>storage.get('v3:sandbox-catat-2027')
  async function load(cloud,fixture=script){
    const magic={id:'magic',value:'',focus(){}},commit={},warn={}
    const slot={setAttribute(){},querySelector(s){return s==='.smartpaper'&&this.innerHTML?.includes('class="smartpaper"')?{}:null}}
    const dock={classList:{remove(){},add(){},toggle(){}},contains(){return false},querySelectorAll(){return []},querySelector(s){return s==='#smart'?slot:s==='[data-go=commit]'?commit:null}}
    const events={},screen={querySelector(s){return ({'#magic':magic,'.capture2':dock,'#smart .warn':warn,'[data-go=commit]':commit})[s]}},field={id:'sentence',value:'',style:{},scrollHeight:47}
    const save={},status={},options={},response={}
    const dialog={style:{setProperty(){}},setAttribute(){},querySelectorAll:()=>[],
      set innerHTML(text){this.text=text;field.value=text.match(/<textarea[^>]*>(.*?)<\/textarea>/s)?.[1]??''},
      querySelector(selector){if(this.text?.includes('id="sentence"'))return ({'#sentence':field,'.quick-save':save,'#quick-status':status,'.quick-options':options,'.response':response})[selector]},
      close(){this.open=false},showModal(){this.open=true}}
    const root={querySelector:q=>q==='dialog'?dialog:screen,addEventListener(k,fn){events[k]=fn}}
    const browser={localStorage,innerHeight:680,addEventListener(k,fn){events[k]=fn},scrollTo(){}}
    const context={document:{visibilityState:'visible',querySelector:()=>root,addEventListener(){}},window:browser,indexedDB,navigator:{onLine:true},crypto,AbortController,DOMException,File,TextDecoder,setInterval(){},cloud,FormData:class {constructor(t){return new Map(Object.entries(t.values))}}}
    ;(cloud?withAccount:fixture).runInNewContext({...context,setTimeout,clearTimeout})
    await tick()
    return {screen,dialog,field,save,status,options,online(){events.online();return tick()},fill(text){field.value=text;events.input({target:field})},
      magic,slot,commit,warn,edit(edit,value){events.input({target:{dataset:{edit},value}})},
      async type(value){magic.value=value;events.input({target:magic});await new Promise(resolve=>setTimeout(resolve,145))},
      click(go,id){events.click({target:{closest:()=>({dataset:{go,id}})}});return tick()},
      submit(form='quick',values={sentence:field.value}){events.submit({preventDefault(){},target:{dataset:{form},values}});return tick()}}
  }
  return {stored,load,storage,fail:where=>{fault=where}}
}
test('Home: preview, choices, edit, invalid values, double submit, prior month and undo',async()=>{
  const f=demo(),ui=await f.load()
  await ui.submit('month',{period:'2027-01'})
  await ui.type('kopi 25k');assert.match(ui.slot.innerHTML,/pickWallet/)
  await ui.click('pickWallet','main');assert.match(ui.slot.innerHTML,/SMART RECEIPT/)
  assert.equal(f.stored().entries.length,0)
  ui.edit('amount','-3');assert.ok(ui.commit.disabled);await ui.click('commit');assert.equal(f.stored().entries.length,0)
  ui.edit('date','2026-12-30');ui.edit('amount','30.000');ui.edit('category','out:Belanja')
  const jago=f.stored().wallets[1].id;ui.edit('walletId',jago)
  assert.equal(ui.commit.disabled,false)
  await Promise.all([ui.click('commit'),ui.click('commit')]);assert.equal(f.stored().entries.length,1)
  const row=f.stored().entries[0];assert.equal(row.wallet,jago);assert.equal(row.category,'out:Belanja')
  assert.equal(row.amount,30000);assert.equal(row.day,'2026-12-30');assert.equal(ui.magic.value,'')
  assert.match(ui.screen.innerHTML,/Januari 2027/);assert.match(ui.screen.innerHTML,/Rp3\.720\.000/)
  await ui.click('undo',row.id);assert.match(ui.screen.innerHTML,/Rp3\.750\.000/)
})
for(const fault of ['before','after'])test(`Home: ${fault} commit loss preserves review and stable ID`,async()=>{
  const f=demo();let ui=await f.load();await ui.type('kopi 25k via BCA');ui.edit('amount','35000')
  f.fail(fault);await ui.click('commit');assert.match(ui.slot.innerHTML,/quickStatus/)
  ui=await f.load();assert.match(ui.slot.innerHTML,/quickStatus/);await ui.click('quickStatus')
  if(fault==='before'){
    assert.match(ui.slot.innerHTML,/quickRetry/);ui=await f.load();assert.match(ui.slot.innerHTML,/quickStatus/)
    await ui.click('quickStatus');await ui.click('quickRetry')
  }
  assert.equal(f.stored().entries.length,1);assert.equal(f.stored().entries[0].amount,35000)
})
test('Receipt Club portable HTML loads sample only once and never includes Gemini keys',async()=>{
  const folder=mkdtempSync(join(tmpdir(),'fyn-club-')),path=join(folder,'club.html')
  try{
    execFileSync(process.execPath,['tools/preview.mjs','--club',path])
    const html=readFileSync(path,'utf8')
    assert.doesNotMatch(html,/GEMINI_API_KEY|sb_publishable_|src="\/|href="\/|generativelanguage.googleapis.com/)
    const demoScript=new vm.Script(html.match(/<script type="module">([\s\S]*?)<\/script>/)[1])
    const f=demo(),ui=await f.load(null,demoScript)
    assert.match(ui.screen.innerHTML,/Kopi susu/);assert.match(ui.screen.innerHTML,/Magic Capture/)
    await f.load(null,demoScript);assert.equal(f.storage.get('v3:receipt-club-preview-2').entries.length,9)
  }finally{rmSync(folder,{recursive:true})}
})
test('Actual sample HTML: monthly overview, choices, dismissal, double tap, refresh, restore compatibility',async()=>{
  assert.doesNotMatch(html,/sb_publishable_|src="\/|href="\//)
  const fixture=demo();const {stored}=fixture
  let ui=await fixture.load()
  assert.match(ui.screen.innerHTML,/Rp3\.750\.000/)
  await ui.submit('month',{period:'2027-01'})
  await ui.click('add');assert.match(ui.dialog.text,/for="sentence"/)
  ui.fill('   ');assert.ok(ui.save.disabled)
  ui.fill('kopi via BCA');await ui.submit();assert.match(ui.status.innerHTML,/Berapa harga kopinya/)
  assert.equal(ui.field.value,'kopi via BCA')
  ui.fill('kopi 25k');await ui.submit();assert.match(ui.options.innerHTML,/BCA.*Jago.*Tunai.*Batal/)
  await ui.click('quickCancel');assert.equal(stored().entries.length,0);assert.equal(ui.field.value,'kopi 25k')
  ui.fill('kopi 25k via BCA tgl 30 des 2026');assert.equal(ui.save.disabled,false)
  const pending=ui.submit();assert.ok(ui.save.disabled);await Promise.all([pending,ui.submit()])
  assert.equal(stored().entries.length,1);assert.equal(stored().pending.length,0)
  assert.equal(ui.field.value,'');assert.ok(ui.save.disabled)
  assert.match(ui.status.innerHTML,/Transaksi tersimpan/);assert.match(ui.status.innerHTML,/30 Desember 2026/)
  assert.match(ui.screen.innerHTML,/Januari 2027/);assert.match(ui.screen.innerHTML,/Rp2\.475\.000/)
  assert.doesNotMatch(ui.screen.innerHTML,/strong>kopi</)
  await ui.click('close');await ui.click('prev');assert.match(ui.screen.innerHTML,/strong>kopi</)
  ui=await fixture.load();await ui.click('history');assert.match(ui.screen.innerHTML,/strong>kopi</)
  assert.equal(readBackup(backup(stored())).entries.length,1)
  await ui.click('undo',stored().undo);assert.ok(stored().entries[0].voided)
})
for(const when of ['before','after'])test(`Simulated loss ${when} commit: inspect the same ID on reload before retrying`,async()=>{
  const f=demo();let ui=await f.load();await ui.click('add');ui.fill('gaji 5jt via BCA')
  f.fail(when);await ui.submit()
  assert.match(ui.options.innerHTML,/Periksa status/);assert.doesNotMatch(ui.options.innerHTML,/Coba lagi/)
  ui=await f.load();assert.ok(ui.dialog.open);assert.equal(ui.field.value,'gaji 5jt via BCA');assert.ok(ui.save.disabled)
  await ui.click('quickStatus')
  if(when==='before'){
    assert.match(ui.options.innerHTML,/Coba lagi/);assert.equal(f.stored().entries.length,0);await ui.click('quickRetry')
  }
  assert.match(ui.status.innerHTML,/Transaksi tersimpan/);assert.equal(f.stored().entries.length,1)
  assert.match(ui.screen.innerHTML,/Rp7\.500\.000/)
})
test('Actual options and user text stay escaped; only final category selection commits',async()=>{
  const f=demo(),ui=await f.load();await ui.click('add');ui.fill('uang keluar <img> 25k');await ui.submit()
  await ui.click('quickWallet','main');assert.match(ui.options.innerHTML,/quickCategory/)
  assert.equal(f.stored().entries.length,0);await ui.click('quickCategory','out:Belanja')
  assert.equal(f.stored().entries[0].category,'out:Belanja');assert.doesNotMatch(ui.status.innerHTML,/<img>/)
  assert.match(ui.status.innerHTML,/&lt;img&gt;/)
})
test('Simulated accounts: offline entry stays local, reconnect acknowledges original mutation, second owner is isolated',async()=>{
  const f=demo()
  let offline=true,revision=0
  const sent=[]
  const cloud={key:'fake:first',email:'first@example.test',async sync(book){
    if(book.pending.length) sent.push(book.pending[0].op)
    if(offline)throw Error('offline')
    return {...snapshotOf(book),epoch:'initial',revision:++revision}
  }}
  const b=empty()
  b.wallets=[{id:'main',name:'BCA',type:'bank',opening:100000,archived:false}]
  f.storage.set('v3:fake:first',b)
  const ui=await f.load(cloud)
  await ui.click('add');ui.fill('kopi 25rb via BCA');await ui.submit()
  assert.match(ui.status.innerHTML,/Menunggu sinkronisasi/)
  assert.equal(f.storage.get('v3:fake:first').pending.length,1)
  offline=false;await ui.online()
  assert.doesNotMatch(ui.status.innerHTML,/Menunggu sinkronisasi/)
  assert.match(ui.screen.innerHTML,/Tersinkron/)
  assert.equal(f.storage.get('v3:fake:first').pending.length,0)
  assert.equal(f.storage.get('v3:fake:first').entries.length,1)
  assert.equal(sent.length,2);assert.equal(sent[0],sent[1])
  const other=await f.load({...cloud,key:'fake:second'})
  assert.doesNotMatch(other.screen.innerHTML,/BCA|kopi|Jago/)
  assert.match(other.screen.innerHTML,/Dompet pertama/)
})
