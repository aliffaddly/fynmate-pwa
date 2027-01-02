import {makeEntry,save,today,type Book,type Entry} from './ledger.ts'
import {propose,type QuickPrompt,type QuickRequest,type Review} from './language.ts'

export function receiptEntry(book:Book,request:QuickRequest,review:Review){
  const parsed=propose(request,book)
  if(parsed.state!=='proposal')throw Error('Data berubah. Muat ulang.')
  const {type,name}=parsed.entry
  if(![review.amount,review.date,review.walletId,review.category].every(s=>typeof s==='string'&&s))throw Error('Periksa kembali isian struk.')
  return {...makeEntry(book,type,review.amount,review.date,review.category,name,review.walletId),id:request.id}
}

export type QuickResult = QuickPrompt | {state:'saved'; entry:Entry} | {state:'failed'; title:string}
export const newQuickRequest=(book:Book,text:string):QuickRequest=>({
  id:crypto.randomUUID(),text,day:today(),epoch:book.epoch??'initial'
})

// Called inside the same per-account IndexedDB transaction as manual writes.
// The entry ID is stable across retries; the cloud outbox keeps its original operation ID.
export function quickChange(book:Book,request:QuickRequest,checkOnly=false):{book:Book;result:QuickResult}{
  const error=(title:string)=>({book,result:{state:'correct' as const,title}})
  if(request.epoch!==(book.epoch??'initial') || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(request.id))return error('Data berubah. Muat ulang.')
  const existing=book.entries.find(e=>e.id===request.id)
  if(existing?.voided)return error('Transaksi sudah dibatalkan.')
  if(existing)return {book,result:{state:'saved',entry:existing}}
  if(checkOnly)return {book,result:{state:'failed',title:'Transaksi belum tersimpan.'}}
  const result=propose(request,{wallets:book.wallets,categories:book.categories})
  if(result.state!=='proposal')return {book,result}
  const {type,amount,date,category,name,walletId}=result.entry
  try {
    const entry=request.review?receiptEntry(book,request,request.review):{...makeEntry(book,type,String(amount),date,category,name,walletId),id:request.id}
    return {book:save(book,entry),result:{state:'saved',entry}}
  } catch(errorValue) {
    if(!(errorValue instanceof Error))throw errorValue
    return error(errorValue.message)
  }
}
