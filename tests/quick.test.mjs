import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,putWallet,putBudget,putCategory,progress,reconcile,today,totals,undo} from '../src/ledger.ts'
import {backup,readBackup,snapshotOf} from '../src/files.ts'
import {newQuickRequest,quickChange} from '../src/quick.ts'

const food='out:Makanan & Minuman'
const coffee='kopi 25k via BCA tgl 30 des 2026'
function fixture(){
  const book=putWallet(empty(),{id:'main',name:'BCA',opening:2500000,type:'bank',archived:false})
  return {...book,pending:[],epoch:'initial'}
}
const send=(book,text,extra)=>quickChange(book,{...newQuickRequest(book,text),...extra})

test('Backdating uses the original category, budget, history, undo and sync queue',()=>{
  const book=putBudget(fixture(),'2026-12',food,100000,'new')
  const req=newQuickRequest(book,coffee)
  const {book:next,result}=quickChange(book,req)
  assert.equal(result.state,'saved')
  assert.equal(result.entry.category,food)
  assert.equal(result.entry.note,'kopi')
  assert.equal(result.entry.wallet,'main')
  assert.equal(progress(next,'2026-12')[0].percent,25)
  assert.equal(next.undo,req.id)
  assert.deepEqual(totals(next,'2027-01'),{balance:2475000,in:0,out:0})
  assert.deepEqual(totals(next,'2026-12'),{balance:2475000,in:0,out:25000})
  assert.equal(backup(readBackup(backup(next))),backup(next))
  assert.equal(next.pending.filter(x=>x.table==='entries').length,1)
  assert.ok(!JSON.stringify(next.pending).includes('via BCA'))
  assert.strictEqual(quickChange(next,req).book,next)
  const ack=reconcile(next,{...snapshotOf(next),revision:1,epoch:'initial'},next.pending)
  assert.equal(ack.pending.length,0)
  const reversed=undo(ack,req.id)
  assert.equal(quickChange(reversed,req).result.state,'correct')
  assert.equal(totals(reversed,'2026-12').balance,2500000)
  assert.equal(progress(reversed,'2026-12')[0].spent,0)
})
test('Salary and local date default use original type validations',()=>{
  const b=fixture()
  const r=send(b,'gaji 5jt via bCa tgl 1 jan 2027')
  assert.equal(r.result.entry.category,'in:Gaji')
  assert.deepEqual(totals(r.book,'2027-01'),{balance:7500000,in:5000000,out:0})
  for(const money of ['25k','25rb','25.000','Rp25.000','25 ribu']){
    const {entry}=send(b,`kopi ${money} via BCA`).result
    assert.equal(entry.day,today());assert.equal(entry.amount,25000)
  }
})
for (const text of ['','  ','kopi via BCA','kopi -25k via BCA','kopi 0 via BCA','kopi 10k dan makan 25k via BCA','kopi 25k 30 des via BCA','kopi 25k via BCA 31 Februari 2026','kopi 25k via BCA 1 januari 9999','kopi 25k via X','25k via BCA','kopi $25 via BCA','kopi 1000000000000 via BCA','transfer 100k dari BCA ke Jago','kopi 25k via BCA tgl 31 Februari']){
  test(`No write: ${JSON.stringify(text)}`,()=>{
    const b=fixture(),before=structuredClone(b)
    const result=send(b,text)
    assert.equal(result.result.state,'correct')
    if(text.startsWith('transfer'))assert.equal(result.result.title,'Gunakan tombol Transfer di atas.')
    assert.deepEqual(result.book,before)
  })
}
test('Wallet clarification uses active choices only, scoped to the same book',()=>{
  const b=fixture();b.wallets[0].name='BCA Pribadi'
  const id=crypto.randomUUID()
  b.wallets.push({...b.wallets[0],id,name:'BCA Bisnis'},{...b.wallets[0],id:crypto.randomUUID(),name:'BCA lama',archived:true})
  const req=newQuickRequest(b,'kopi 25rb via bca')
  assert.deepEqual(quickChange(b,req).result.options.map(x=>x.name),['BCA Pribadi','BCA Bisnis'])
  assert.equal(send(b,'kopi 25rb').result.options.length,2)
  assert.equal(quickChange(b,{...req,walletId:b.wallets[2].id}).result.state,'wallet')
  assert.equal(quickChange({...b,epoch:'restored'},{...req,walletId:id}).result.state,'correct')
  assert.equal(quickChange(b,{...req,walletId:id}).result.entry.wallet,id)
  assert.equal(b.entries.length,0)
})
test('Category selection never creates a new or archived category and supports custom names',()=>{
  const b=fixture();b.categories.find(c=>c.id===food).archived=true
  const custom=putCategory(b,{kind:'out',name:'Kedai',id:crypto.randomUUID(),archived:false,color:'#cefa53',glyph:'Coffee'})
  const {result}=send(custom,coffee)
  assert.equal(result.state,'category')
  assert.ok(result.options.every(x=>x.id!==food&&!x.id.startsWith('in:')))
  assert.equal(send(custom,coffee,{categoryId:'in:Gaji'}).result.state,'category')
  const id=custom.categories.at(-1).id
  assert.equal(send(custom,coffee,{categoryId:id}).result.entry.category,id)
  assert.equal(send(custom,'kopi 25rb via BCA kategori Kedai').result.entry.category,id)
})
test('Status lookup never writes and retries never enqueue a second mutation',()=>{
  let book=fixture();const req=newQuickRequest(book,coffee)
  assert.equal(quickChange(book,req,true).result.state,'failed')
  assert.equal(book.pending.length,0)
  for(let i=0;i<12;i++)book=quickChange(book,req).book
  assert.equal(quickChange(book,req,true).result.state,'saved')
  assert.equal(book.entries.length,1);assert.equal(book.pending.length,1)
})
