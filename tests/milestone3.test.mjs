import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {active,empty,totals,putBudget,putWallet,progress,undo,reconcile,upgrade} from '../src/ledger.ts'
import {setSchedule,dueItems,resolveDue,occurrence} from '../src/repeat.ts'
import {backup,readBackup,parseStatement,reviewStatement,importRows,csvExport,snapshotOf} from '../src/files.ts'
import {translateUI,setLocale} from '../src/locale.ts'
const month='2025-02',food='out:Makanan & Minuman'
const base=()=>putBudget(putWallet(empty(),{id:'main',type:'bank',name:'Bank',opening:1000000,archived:false}),month,food,250000)
const mapping={wallet:'main',date:0,note:1,amount:2,debit:2,credit:3,format:'ymd',numbers:'plain',mode:'income'}
const fixture=readFileSync('tests/statement.csv','utf8')
const review=(b=base())=>reviewStatement(b,parseStatement(fixture),mapping)
const selected=new Map([[0,'in:Gaji'],[1,food]])
const rule={id:crypto.randomUUID(),start:'2025-01-31',kind:'out',wallet:'main',category:food,amount:12345,note:'Lunch',frequency:'month',state:'active'}
test('statement preview, duplicate override, exclusions and single batch totals',()=>{
  const b=base(),rows=review(b)
  assert.equal(rows[1].entry.note,'Lunch, coffee');assert.ok(rows[2].duplicate&&rows[3].error&&rows[4].transfer)
  assert.equal(active(b).length,0)
  const imported=importRows(b,rows,selected)
  assert.deepEqual(totals(imported,month),{in:500000,out:150000,balance:1350000})
  assert.equal(progress(imported,month)[0].percent,60)
  assert.equal(new Set(imported.entries.map(e=>e.batch)).size,1)
  assert.ok(review(imported)[0].duplicate)
  assert.equal(active(importRows(b,rows,new Map([...selected,[2,food]]))).length,3)
  assert.throws(()=>importRows(imported,rows,selected))
})
test('bad selections and stale category changes do not partially commit',()=>{
  const b=base(),copy=structuredClone(b)
  for(const s of [new Map(),new Map([...selected,[3,food]]),new Map([[0,'in:Gaji'],[1,'in:Gaji']])])assert.throws(()=>importRows(b,review(b),s))
  assert.deepEqual(b,copy)
})
test('500 line statement including trailing newline imports and restores; row 501 is refused',()=>{
  const input='date,note,amount\n'+Array.from({length:500},(_,i)=>`2025-02-02,Coffee ${i},-25000\n`).join('')
  const b=base(),rows=reviewStatement(b,parseStatement(input),mapping)
  const after=readBackup(backup(importRows(b,rows,new Map(rows.map((_,i)=>[i,food])))))
  assert.equal(after.entries.length,500);assert.equal(totals(after,month).out,12500000)
  assert.throws(()=>parseStatement(input+'2025-02-02,Extra,-1000\n'))
})
test('UTF-8 BOM, split amounts, escaped quotes, embedded newlines and invalid fractions',()=>{
  const rows=parseStatement('\uFEFFdate;note;debit;credit\r\n02/02/2025;"Tea ""A""\nB";25.000,00;\r\n03/02/2025;Gift;;10.000\r\n04/02/2025;Bad;10;12\r\n05/02/2025;Decimal;1,50;',';')
  const result=reviewStatement(base(),rows,{...mapping,mode:'split',format:'dmy',numbers:'id'})
  assert.equal(result[0].entry.note,'Tea "A"\nB');assert.equal(result[0].entry.amount,25000)
  assert.equal(result[1].entry.kind,'in');assert.equal(result[1].entry.day,'2025-02-03')
  assert.ok(result[2].error&&result[3].error)
  assert.throws(()=>parseStatement('a,b,c\n1,"bad,2'))
  assert.throws(()=>reviewStatement(base(),rows,{...mapping,date:1}))
})
test('US formatting and reversed sign convention require explicit choices',()=>{
  const result=reviewStatement(base(),parseStatement('date,note,value\n02/28/2025,Coffee,"25,000.00"\n02/27/2025,Gift,-500'),{...mapping,mode:'expense',format:'mdy',numbers:'en'})
  assert.deepEqual(result.map(x=>[x.entry.kind,x.entry.amount]),[['out',25000],['in',500]])
})
test('spreadsheet formula protection and stable columns preserve quoted descriptions',()=>{
  const b=importRows(base(),review(),selected)
  b.entries[0].note=' =SUM(A1:A2)';b.wallets[0].name='@bank'
  const doc=csvExport(b),rows=parseStatement(doc)
  assert.equal(rows[0].join(','),'date,note,type,amount_idr,wallet,to_wallet,category,batch_id')
  assert.ok(rows.some(row=>row[1]==="' =SUM(A1:A2)"));assert.equal(rows[1][4],"'@bank")
})
test('calendar anchors survive February, leap years and weekly year boundaries',()=>{
  assert.deepEqual([0,1,2].map(i=>occurrence(rule,i)),['2025-01-31','2025-02-28','2025-03-31'])
  assert.equal(occurrence({...rule,start:'2024-01-31'},1),'2024-02-29')
  assert.equal(occurrence({...rule,start:'2024-12-30',frequency:'week'},1),'2025-01-06')
})
test('no automatic posting, skipped and undone dates stay resolved after restore',()=>{
  const b=setSchedule(base(),rule),items=dueItems(b,'2025-03-31')
  assert.equal(items.length,3);assert.equal(active(b).length,0)
  const skipped=resolveDue(b,items[0],true),posted=resolveDue(skipped,items[1],false)
  assert.equal(progress(posted,month)[0].spent,12345)
  assert.throws(()=>resolveDue(posted,items[1],false))
  const restored=readBackup(backup(undo(posted,posted.undo)))
  assert.equal(dueItems(restored,'2025-03-31')[0].day,'2025-03-31')
  assert.equal(active(restored).length,0)
  assert.equal(dueItems(setSchedule(restored,{...rule,state:'paused'})).length,0)
  assert.equal(dueItems(setSchedule(restored,{...rule,state:'archived'})).length,0)
})
test('backup round trip excludes session and outbox, rejects corruption and orphan records',()=>{
  const b=importRows(base(),review(),selected),raw=backup(b)
  assert.deepEqual(snapshotOf(readBackup(raw)),snapshotOf(b));assert.ok(!raw.includes('pending'))
  for(const mutate of [f=>f.version=999,f=>f.data.wallets=[],f=>f.data.entries[0].amount=0.5,f=>f.data.entries[0].category=food,f=>f.data.categories[0].color='red;',f=>f.data.entries.push(f.data.entries[0]),f=>f.data.budgets[0].limit=-1,f=>f.data.entries[1].day='2025-02-29']){
    const file=JSON.parse(raw);mutate(file);assert.throws(()=>readBackup(JSON.stringify(file)))
  }
  assert.equal(backup(b),raw)
})
test('custom budget cycle anchor survives backup and rejects invalid anchor days',()=>{
  const b=putBudget(base(),'2025-12-23',food,300000),restored=readBackup(backup(b))
  assert.deepEqual(snapshotOf(restored),snapshotOf(b))
  const file=JSON.parse(backup(b));file.data.budgets[0].cycleDay=32
  assert.throws(()=>readBackup(JSON.stringify(file)))
})
test('v2 upgrades preserve the wallet; cloud replacement blocks stale offline changes',()=>{
  const {schedules,...old}=base(),b=upgrade(old)
  assert.deepEqual(b.schedules,[]);assert.equal(b.wallets.length,1)
  const remote={...snapshotOf(empty()),epoch:crypto.randomUUID(),revision:4}
  assert.throws(()=>reconcile(b,remote,[]),/RESTORE_CONFLICT/)
  assert.equal(reconcile({...b,pending:[]},remote,[]).wallets.length,0)
})
test('owner-scoped SQL contract retains older generations and checks revision',()=>{
  const sql=readFileSync('supabase/003_fynmate.sql','utf8')
  assert.doesNotMatch(sql,/\b(drop|truncate|delete from|security definer)\b/i)
  for(const term of ['enable row level security','security invoker','base_revision is distinct from rev','who is distinct from owner_id','auth.uid()','pg_advisory_xact_lock','epoch=gen','fyn_receipts'])assert.ok(sql.includes(term))
  assert.match(readFileSync('src/main.tsx','utf8'),/rpc\('fyn_sync_v3'/)
})
test('language only translates interface labels, not values or IDs',()=>{
  setLocale('en');assert.equal(translateUI('<label>Jenis<input value="Jenis"></label>'),'<label>Type<input value="Jenis"></label>');setLocale('id')
})
