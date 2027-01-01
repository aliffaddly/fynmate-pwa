import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {currentBudgetPeriod,today} from '../src/ledger.ts'
import {backup} from '../src/files.ts'

test('standalone preview: exercise actual form handlers with simulated browser storage and DOM',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'fyn-test-'))
  const path=join(dir,'preview.html')
  let html
  try {execFileSync(process.execPath,['tools/preview.mjs',path]);html=readFileSync(path,'utf8')}
  finally {rmSync(dir,{recursive:true})}
  const script=new vm.Script(html.match(/<script type="module">([\s\S]*?)<\/script>/)[1])
  const data=new Map()
  const prefs=new Map()
  const localStorage={getItem:key=>prefs.get(key),setItem:(key,value)=>prefs.set(key,value)}
  const indexedDB={open(){
    const req={result:{close(){},transaction(){
      let requests=0
      const tx={objectStore:()=>({get(key){
        const read={result:structuredClone(data.get(key))}
        requests++
        queueMicrotask(()=>{read.onsuccess();if(!--requests)tx.oncomplete()});return read
      },put(value,key){data.set(key,structuredClone(value))}})};return tx
    }}}
    queueMicrotask(()=>req.onsuccess());return req
  }}
  const tick=async()=>{for(let attempt=0;attempt<4;attempt++)await new Promise(resolve=>setImmediate(resolve))}
  async function load(){
    const handlers={}, screen={}, dialog={setAttribute(){},querySelector(){},close(){this.open=false},showModal(){this.open=true}}
    const root={querySelector:q=>q==='dialog'?dialog:screen,addEventListener(k,fn){handlers[k]=fn}}
    script.runInNewContext({document:{querySelector:()=>root,addEventListener(){}},window:{localStorage,addEventListener(){},scrollTo(){}},indexedDB,navigator:{onLine:true},crypto,AbortController,File,TextDecoder,setInterval(){},FormData:class {constructor(t){return new Map(Object.entries(t.values))}}})
    await tick()
    return {screen,dialog,change(name,value,form){handlers.change({target:{name,value,form}})},
      click(go,id){handlers.click({target:{closest:()=>({dataset:{go,id}})}});return tick()},
      submit(form,values,id){handlers.submit({preventDefault(){},target:{dataset:{form,id},values}});return tick()}}
  }
  let ui=await load()
  await ui.submit('wallet',{name:'Test',raw:'4.611.000'})
  assert.equal(data.get('v3:sandbox-v1')?.wallets.length,1,ui.screen.innerHTML)
  await ui.click('add')
  await ui.submit('quickEntry',{phrase:'kopi 25000 via Test'})
  assert.match(ui.screen.innerHTML,/Rp4\.586\.000/)
  assert.match(ui.screen.innerHTML,/kopi/)
  assert.equal(data.get('v3:sandbox-v1').entries.filter(entry=>!entry.voided).length,1)
  const quickId=data.get('v3:sandbox-v1').undo
  await ui.click('undo',quickId)
  ui=await load()
  assert.match(ui.screen.innerHTML,/Rp4\.611\.000/)
  assert.doesNotMatch(ui.screen.innerHTML,/kopi/)
  await ui.submit('entry',{raw:'25.000',wallet:'main',category:'out:Makanan & Minuman',day:today(),note:'Kopi <susu>'})
  assert.match(ui.dialog.innerHTML,/Simpan transaksi/)
  await ui.click('save');ui=await load()
  assert.match(ui.screen.innerHTML,/Rp4\.586\.000/);assert.match(ui.screen.innerHTML,/Kopi &lt;susu&gt;/)
  await ui.click('undo',ui.screen.innerHTML.match(/data-go="undo" data-id="([^"]+)"/)[1])
  ui=await load();assert.match(ui.screen.innerHTML,/Rp4\.611\.000/);assert.doesNotMatch(ui.screen.innerHTML,/Kopi/)
  await ui.click('wallet');await ui.click('walletForm')
  await ui.submit('wallet',{name:'Bank',type:'bank',raw:'0'})
  const stored=()=>data.get('v3:sandbox-v1')
  const other=stored().wallets[1].id
  await ui.click('move')
  const destinations=ui.dialog.innerHTML.match(/<select name="to">(.*?)<\/select>/)[1]
  assert.doesNotMatch(destinations,/value="main"/)
  assert.match(destinations,/>Bank</)
  const target={value:other}
  ui.change('wallet',other,{dataset:{form:'entry'},querySelector:()=>target})
  assert.match(target.innerHTML,/value="main"/)
  assert.doesNotMatch(target.innerHTML,/>Bank</)
  await ui.click('close')
  await ui.click('categories');await ui.click('categoryForm')
  await ui.submit('category',{name:'Buku',kind:'out',glyph:'BookOpen',color:'#c3adff'})
  const category=stored().categories.at(-1).id
  await ui.click('settings');ui.change('categoryLanguage','en')
  ui=await load();await ui.click('categories')
  assert.match(ui.screen.innerHTML,/>Food &amp; Drinks</)
  assert.match(ui.screen.innerHTML,/>Salary</)
  assert.match(ui.screen.innerHTML,/>(?:B|&#66;)uku</)
  await ui.click('categoryForm','in:Gaji')
  assert.match(ui.dialog.innerHTML,/value="Salary"/)
  await ui.submit('category',{name:'Salary',glyph:'Gift',color:'#c3adff'},'in:Gaji')
  assert.equal(stored().categories.find(c=>c.id==='in:Gaji').name,'Gaji')
  await ui.click('settings');ui.change('categoryLanguage','id')
  assert.match(ui.screen.innerHTML,/>Gaji</)
  await ui.click('budget');await ui.click('budgetForm')
  await ui.submit('budget',{period:today().slice(0,7),category,raw:'50.000'})
  assert.match(ui.screen.innerHTML,/Rp50\.000/)
  const add=async(kind,raw,wallet,cat='',to='')=>{
    await ui.click('add');await ui.click(kind)
    await ui.submit('entry',{raw,wallet,category:cat,day:today(),note:kind,to})
    await ui.click('save')
  }
  await add('in','100000','main','in:Gaji')
  await add('move','60000','main','',other)
  assert.match(ui.screen.innerHTML,/Rp4\.711\.000/)
  await add('out','40000',other,category)
  ui=await load();await ui.click('budget');assert.match(ui.screen.innerHTML,/80%.*Hampir habis/)
  await ui.click('history')
  assert.match(ui.screen.innerHTML,/Uang masuk Rp100\.000.*Uang keluar Rp40\.000.*Transfer Rp60\.000/)
  await ui.click('filters');await ui.submit('filters',{query:'',wallet:'',category,kind:'',from:'',until:''})
  assert.match(ui.screen.innerHTML,/Total hasil.*Uang keluar Rp40\.000/)
  assert.doesNotMatch(ui.screen.innerHTML,/Uang masuk Rp100\.000/)
  await ui.click('wallet');assert.match(ui.screen.innerHTML,/Rp20\.000/)
  const expenseId=stored().entries.at(-1).id
  await ui.click('history');await ui.click('detail',expenseId);await ui.click('edit',expenseId)
  await ui.submit('entry',{raw:'25.000',wallet:other,category,day:today(),note:'Buku'})
  await ui.click('save');await ui.click('budget');assert.match(ui.screen.innerHTML,/50%/)
  await ui.click('delete',expenseId);await ui.click('confirmDelete',expenseId)
  assert.match(ui.screen.innerHTML,/>0%/)
  await ui.click('archiveCategory',category);assert.equal(stored().categories.at(-1).archived,true)
  await ui.click('removeBudget',stored().budgets[0].id);await ui.click('confirmBudget',stored().budgets[0].id)
  assert.equal(stored().budgets[0].removed,true)
  const cycleStart=today().slice(0,7)+'-23'
  await ui.click('cycleSetup');assert.match(ui.dialog.innerHTML,/data-form="cycle"/)
  const cycleEnd=new Date(cycleStart+'T12:00:00');cycleEnd.setMonth(cycleEnd.getMonth()+1);cycleEnd.setDate(cycleEnd.getDate()-1)
  const expectedRange=[cycleStart,cycleEnd.toISOString().slice(0,10)].map(day=>new Date(day+'T12:00:00').toLocaleDateString('id-ID',{day:'numeric',month:'short',year:'numeric'})).join(' - ')
  await ui.submit('cycle',{periodStart:cycleStart});assert.ok(ui.screen.innerHTML.includes(expectedRange))
  await ui.click('budgetForm');assert.match(ui.dialog.innerHTML,new RegExp(`value="${cycleStart}"`))
  await ui.submit('budget',{period:cycleStart,category:'out:Belanja',raw:'3000000'})
  assert.ok(stored().budgets.some(x=>x.month===cycleStart&&x.cycleDay===23&&x.limit===3000000),JSON.stringify(stored().budgets))
  assert.match(ui.screen.innerHTML,/Rp3\.000\.000/);assert.match(ui.screen.innerHTML,/untuk \d+ hari/)
  const activeStart=currentBudgetPeriod(today(),23),activeEnd=new Date(activeStart+'T12:00:00')
  activeEnd.setMonth(activeEnd.getMonth()+1);activeEnd.setDate(activeEnd.getDate()-1)
  const activeRange=[activeStart,activeEnd.toISOString().slice(0,10)].map(day=>new Date(day+'T12:00:00').toLocaleDateString('id-ID',{day:'numeric',month:'short',year:'numeric'})).join(' - ')
  ui=await load();await ui.click('budget');assert.ok(ui.screen.innerHTML.includes(activeRange))
  await ui.click('settings');await ui.click('theme');assert.equal(prefs.get('theme:sandbox-v1'),'dark')
  await ui.click('settings');ui.change('categoryLanguage','en');await ui.click('home')
  assert.match(ui.screen.innerHTML,/Weekly cash flow/);assert.match(ui.screen.innerHTML,/Spending breakdown/)
  assert.match(ui.screen.innerHTML,/Income Rp100.000, Expense Rp0/)
  await ui.click('repeat');await ui.click('newSchedule');await ui.click('scheduleOut')
  await ui.submit('schedule',{kind:'out',wallet:'main',category:'out:Belanja',note:'Rent',raw:'25000',start:today(),frequency:'month'})
  const due='r:'+stored().schedules[0].id+':'+today()
  assert.match(ui.screen.innerHTML,/Rent/);await ui.click('due',due)
  assert.match(ui.dialog.innerHTML,/Rp25.000/);await ui.click('post',due)
  ui=await load();assert.doesNotMatch(ui.screen.innerHTML,/Review due items/)
  assert.equal(stored().entries.filter(e=>e.id===due).length,1)
  const saved=backup(stored())
  await ui.click('files');await ui.click('csv')
  await ui.submit('csv',{file:new File([readFileSync('tests/statement.csv')],'demo.csv'),sep:','})
  assert.match(ui.dialog.innerHTML,/Map columns/)
  await ui.submit('map',{date:'0',note:'1',amount:'2',wallet:'main',numbers:'plain',format:'ymd',mode:'income'})
  assert.match(ui.dialog.innerHTML,/Possible duplicate/);assert.match(ui.dialog.innerHTML,/Possible transfer/)
  assert.equal(backup(stored()),saved)
  await ui.submit('import',{pick0:'on',cat0:'in:Gaji',pick1:'on',cat1:'out:Belanja'})
  assert.match(ui.dialog.innerHTML,/2 imported/);assert.equal(stored().entries.filter(e=>e.batch).length,2)
  await ui.click('files');await ui.click('restore');await ui.submit('restore',{file:new File([saved],'demo.json')})
  assert.match(ui.dialog.innerHTML,/Replace and restore/);await ui.submit('replace',{})
  assert.equal(stored().entries.filter(e=>e.batch).length,2)
  await ui.submit('replace',{confirm:'on'});ui=await load();assert.equal(backup(stored()),saved)
  assert.doesNotMatch(ui.screen.innerHTML,/Review due items/)
})
