import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {active,balances,budgetCycleDay,budgetDaysRemaining,currentBudgetPeriod,empty,makeEntry,progress,putBudget,putCategory,putWallet,reconcile,removeEntry,save,shiftBudgetPeriod,totals,undo,upgrade} from '../src/ledger.ts'

const a={id:'main',name:'A',opening:1000000,type:'cash',archived:false}
const b={...a,id:'b',name:'B',opening:0,type:'digital'}
const base=()=>putWallet(putWallet(empty(),a),b)
const month='2025-02', day=month+'-28', food='out:Makanan & Minuman'
const add=(book,kind,amount,wallet='main',to='')=>save(book,makeEntry(book,kind,String(amount),day,kind==='in'?'in:Gaji':food,'',wallet,to))
const snapshot=({wallets,categories,budgets,entries})=>structuredClone({wallets,categories,budgets,entries})

test('Blanc reconciliation: cash, e-wallet, monthly totals and budget',()=>{
  let book=putBudget(base(),month,food,250000)
  book=add(add(book,'in',500000),'out',150000)
  book=add(book,'move',300000,'main','b')
  assert.deepEqual([...balances(book).values()],[1050000,300000])
  const t=totals(book,month)
  assert.deepEqual(t,{balance:1350000,in:500000,out:150000})
  assert.equal(t.in-t.out,350000)
  assert.deepEqual(totals(book,'2025-03'),{balance:1350000,in:0,out:0})
  const [p]=progress(book,month)
  assert.deepEqual([p.spent,p.remaining,p.percent],[150000,100000,60])
  assert.equal(active(book).length,3)
})
test('an atomic transfer can be edited, deleted or undone without affecting net worth',()=>{
  const sent=add(base(),'move',300000,'main','b'),row=active(sent)[0]
  assert.equal(sent.entries.length,1)
  assert.deepEqual([...balances(undo(sent,row.id)).values()],[1000000,0])
  const edited=save(sent,makeEntry(sent,'move','25000',day,'','','b','main',row),row)
  assert.deepEqual([...balances(edited).values()],[1025000,-25000])
  assert.equal(active(edited).length,1)
  const deleted=removeEntry(edited,row.id)
  assert.deepEqual([...balances(deleted).values()],[1000000,0])
  assert.throws(()=>save(deleted,row,row))
  assert.throws(()=>add(sent,'move',100,'b','b'))
  assert.throws(()=>add(sent,'move',100,'main','missing'))
})
test('income edits move between months and wallets, then confirmed removal recalculates',()=>{
  const first=add(base(),'in',70000), row=first.entries[0]
  const edited=save(first,makeEntry(first,'in','90000','2025-03-01','in:Hadiah','gift','b','',row),row)
  assert.equal(totals(edited,month).in,0)
  assert.equal(totals(edited,'2025-03').in,90000)
  assert.equal(balances(edited).get('b'),90000)
  assert.equal(totals(removeEntry(edited,row.id),month).balance,1000000)
  assert.throws(()=>makeEntry(edited,'in','100',day,food,''))
})
test('wallet archives preserve the ledger, renames and corrections never create income',()=>{
  const book=add(base(),'move',50000,'main','b')
  const archived=putWallet(book,{...b,archived:true})
  assert.equal(totals(archived,month).balance,1000000)
  assert.throws(()=>add(archived,'in',5000,'b'))
  assert.throws(()=>putWallet(archived,{...a,archived:true}))
  const corrected=putWallet(archived,{...a,name:'Bank',type:'bank',opening:700000})
  assert.deepEqual(totals(corrected,month),{balance:700000,in:0,out:0})
  assert.equal(balances(putWallet(corrected,b)).get('b'),50000)
  assert.throws(()=>putWallet(book,{...b,name:' a '}))
})
test('category IDs survive rename, archive and reactivation, with matching budgets',()=>{
  const c={...base().categories[0],id:crypto.randomUUID(),name:'Buku',glyph:'BookOpen'}
  let book=putBudget(putCategory(base(),c),month,c.id,40000)
  book=save(book,makeEntry(book,'out','35000',day,c.id,'Buku'))
  const archived=putCategory(book,{...c,name:'Bacaan',archived:true})
  assert.equal(progress(archived,month)[0].spent,35000)
  assert.throws(()=>makeEntry(archived,'out','1',day,c.id,''))
  assert.throws(()=>putCategory(book,{...c,kind:'in'}))
  assert.throws(()=>putCategory(book,{...c,color:'bad'}))
  assert.throws(()=>putCategory(book,{...c,id:'different'}))
  assert.equal(makeEntry(putCategory(archived,c),'out','1',day,c.id,'').category,c.id)
})
test('budgets aggregate across wallets; thresholds, duplicates, edits and removal',()=>{
  let book=putBudget(base(),month,food,100000)
  assert.throws(()=>putBudget(book,month,food,200000))
  assert.throws(()=>putBudget(book,month,'in:Gaji',200000))
  assert.throws(()=>putBudget(book,'2025-13',food,200000))
  assert.throws(()=>putBudget(base(),month,food,0))
  book=add(add(book,'out',10000),'out',70000,'b')
  assert.equal(progress(book,month)[0].status,'Hampir habis')
  book=add(book,'out',20000)
  assert.equal(progress(book,month)[0].status,'Batas tercapai')
  book=add(book,'out',20000)
  const p=progress(book,month)[0]
  assert.deepEqual([p.status,p.percent,p.remaining],['Terlewati',120,-20000])
  assert.equal(progress(putBudget(book,month,food,200000,'edit'),month)[0].percent,60)
  book=putBudget(book,'2025-03',food,50000)
  assert.equal(progress(book,'2025-03')[0].spent,0)
  book=putBudget(book,month,food,100000,'remove')
  assert.equal(progress(book,month).length,0);assert.equal(active(book).length,4)
  assert.equal(progress(putBudget(book,month,food,150000),month)[0].spent,120000)
})
test('anchored budget periods include both boundary dates and span calendar months',()=>{
  const period='2025-12-23'
  let book=putBudget(base(),period,food,500000)
  const expense=(amount,date)=>save(book,makeEntry(book,'out',String(amount),date,food,'expense'))
  book=expense(10000,'2025-12-22')
  book=expense(100000,'2025-12-23')
  book=expense(200000,'2026-01-22')
  book=expense(300000,'2026-01-23')
  assert.deepEqual([progress(book,period)[0].spent,progress(book,period)[0].remaining],[300000,200000])
  assert.equal(budgetCycleDay(book),23)
  assert.equal(currentBudgetPeriod('2026-01-22',23),period)
  assert.equal(shiftBudgetPeriod(period,1,23),'2026-01-23')
  assert.equal(budgetDaysRemaining(book,period,'2026-01-20'),3)
  assert.equal(budgetDaysRemaining(book,period,'2026-01-23'),0)
  const updated=putBudget(book,'2026-01-20',food,500000)
  assert.equal(budgetCycleDay({...updated,budgets:[...updated.budgets].reverse()}),20)
})
test('Milestone 1 migration retains transaction ID, void, outbox and Undo without mutating the original',()=>{
  const old={id:crypto.randomUUID(),kind:'out',amount:25000,day,note:'Kopi',category:'Makanan & Minuman',created:123,voided:false}
  const v1={wallet:{name:'Utama',opening:100000},entries:[old,{...old,id:crypto.randomUUID(),voided:true}],pending:[old],undo:old.id}
  const before=structuredClone(v1),converted=upgrade(v1)
  assert.equal(upgrade(converted),converted);assert.deepEqual(before,v1)
  assert.equal(converted.pending[0].value.wallet,'main');assert.equal(converted.pending[0].value.category,food)
  assert.equal(active(converted).length,1);assert.equal(totals(converted,month).balance,75000)
  assert.equal(totals(undo(converted,converted.undo),month).balance,100000)
})
test('sync response preserves offline edits, wallet and budget changes in flight',()=>{
  const sent=add(base(),'in',50000)
  const later=putBudget(putWallet(sent,{...b,name:'Bank'}),month,food,200000)
  const merged=reconcile(later,snapshot(sent),sent.pending)
  assert.equal(merged.pending.length,2);assert.equal(merged.wallets[1].name,'Bank')
  assert.equal(progress(merged,month)[0].limit,200000)
  assert.throws(()=>reconcile(merged,{wallet:null,entries:[]},[]))
  assert.equal(reconcile(merged,snapshot(merged),merged.pending).pending.length,0)
})
test('partial snapshots never clear pending changes or replace previously synced records',()=>{
  const local=putBudget(add(base(),'out',25000),month,food,100000)
  const complete=snapshot(local), before=structuredClone(local)
  const synced=reconcile(local,complete,local.pending)
  for(const table of ['wallets','categories','entries','budgets']){
    const incomplete={...complete,[table]:complete[table].slice(1)}
    assert.throws(()=>reconcile(local,incomplete,local.pending))
    assert.throws(()=>reconcile(synced,incomplete,[]))
  }
  assert.deepEqual(local,before)
  assert.equal(synced.pending.length,0)
  assert.equal(progress(synced,month)[0].spent,25000)
})
test('static SQL contract: additive, user scoped, seeded IDs and RPC agree with the client',()=>{
  const sql=readFileSync('supabase/002_fynmate.sql','utf8')
  assert.doesNotMatch(sql,/\b(drop|truncate|delete from|security definer)\b/i)
  assert.match(sql,/security invoker/);assert.match(sql,/enable row level security/)
  assert.match(sql,/public\.fyn_sync_v2\(owner_id uuid,changes jsonb\)/)
  assert.match(readFileSync('supabase/003_fynmate.sql','utf8'),/public\.fyn_sync_v2\(who,'\[\]'::jsonb\)/)
  for(const c of empty().categories)assert.ok(sql.includes(`('${c.kind}','${c.name}','${c.glyph}','${c.color}')`))
})
