import test from 'node:test'
import assert from 'node:assert/strict'
import {active,empty,makeEntry,parseAmount,reconcile,rupiah,save,today,totals,undo} from '../src/ledger.ts'
const wallet={name:'Test',opening:4611000,id:'main',type:'cash',archived:false}
const base={...empty(),wallets:[wallet]}
const snapshot=(entries)=>({wallets:[wallet],entries,budgets:[],categories:base.categories})
const month=today().slice(0,7)
const expense=(b=base)=>makeEntry(b,'out','Rp25.000',today(),'out:Makanan & Minuman','Kopi')
const refresh=b=>JSON.parse(JSON.stringify(b))
test('Rp25.000, refresh state, Undo and reload',()=>{
  const row=expense(), b=refresh(save(base,row))
  assert.deepEqual(totals(b,month),{balance:4586000,in:0,out:25000})
  assert.equal(active(b)[0].id,row.id)
  const after=refresh(undo(b,b.undo))
  assert.deepEqual(active(after),[])
  assert.equal(rupiah(totals(after,month).balance),'Rp4.611.000')
})
test('unique IDs and most recent save only',()=>{
  const one=expense(), b=save(base,one), two=expense(b)
  const next=save(save(b,two),two)
  assert.deepEqual(active(next),[two,one]);assert.equal(undo(next,one.id),next)
  assert.deepEqual(active(undo(next,two.id)),[one])
})
test('a delayed cloud acknowledgement cannot undo the cancellation',()=>{
  const e=expense(), sent=save(base,e), cancelled=undo(sent,e.id)
  const delayed=reconcile(cancelled,snapshot([e]),sent.pending)
  assert.equal(active(delayed).length,0);assert.equal(delayed.pending[0].value.voided,true)
  const final=reconcile(delayed,snapshot(delayed.entries),delayed.pending)
  assert.deepEqual(final.pending,[]);assert.equal(totals(final,month).balance,4611000)
})
test('unsynced expenses survive an older server response; restored snapshot includes synced entries',()=>{
  const a=expense(), b=save(base,a), c=expense(b)
  const merged=reconcile(save(b,c),snapshot([a]),b.pending)
  assert.deepEqual(merged.pending.map(x=>x.value),[c]);assert.equal(active(merged).length,2)
  const fresh=reconcile(empty(),snapshot([a,c]),[])
  assert.deepEqual(active(fresh),[c,a]);assert.equal(fresh.pending.length,0)
})
test('opening balance and previous month do not count as income this month',()=>{
  const b=save(base,makeEntry(base,'in','150.000','2000-01-01','in:Gaji',''))
  assert.deepEqual(totals(b,month),{balance:4761000,in:0,out:0})
})
test('reject invalid input and unsafe integer totals',()=>{
  for(const raw of ['','0','2.50','2,5','-25','25e3','1.000.000.000.000'])assert.throws(()=>parseAmount(raw))
  for(const day of ['2099-10-10','2025-02-29',''])assert.throws(()=>makeEntry(base,'out','1',day,'out:Belanja',''))
  assert.throws(()=>totals({...base,entries:[{...expense(),kind:'in',amount:Number.MAX_SAFE_INTEGER}]},month))
})
