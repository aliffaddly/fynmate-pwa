import test from 'node:test'
import assert from 'node:assert/strict'
import {empty} from '../src/ledger.ts'
import {parseQuickEntry} from '../src/quick-entry.ts'

const book={...empty(),wallets:[
  {id:'cash',name:'Tunai',opening:0,type:'cash',archived:false},
  {id:'bca',name:'BCA',opening:0,type:'bank',archived:false}
]}

test('parses Indonesian expense phrase and assigns the previous year when needed',()=>{
  const entry=parseQuickEntry('kopi 25000 via BCA tgl 30 dec',book,new Date(2027,0,1,12))
  assert.deepEqual(entry,{kind:'out',amount:25000,category:'out:Makanan & Minuman',note:'kopi',day:'2026-12-30',wallet:'bca',to:''})
})

test('parses compact rupiah amounts and defaults the date to today',()=>{
  const entry=parseQuickEntry('ngopi 25 ribu pakai BCA',book,new Date(2027,0,1,12))
  assert.equal(entry.amount,25000)
  assert.equal(entry.note,'ngopi')
  assert.equal(entry.day,'2027-01-01')
})

test('rejects an explicit wallet that is not in the book',()=>{
  assert.throws(()=>parseQuickEntry('kopi 25000 via Mandiri',book),/Dompet yang disebut tidak ditemukan/)
})