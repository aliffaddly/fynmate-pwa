import {empty,upgrade,type Book} from './ledger.ts'

const database = () => new Promise<IDBDatabase>((resolve,reject)=>{
  const req=indexedDB.open('fynmate',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('books')
  req.onerror=()=>reject(req.error)
  req.onsuccess=()=>resolve(req.result)
})

// One atomic write includes the wallet, transactions, outbox and Undo pointer.
export async function change(key:string,edit?:(b:Book)=>Book):Promise<Book> {
  const db=await database()
  try {
    return await new Promise<Book>((resolve,reject)=>{
      const tx=db.transaction('books',edit?'readwrite':'readonly')
      const books=tx.objectStore('books')
      // Keep v1 untouched: an old cached tab must never interpret v2 as its own book.
      const target='v3:'+key
      const get=books.get(target)
      let next:Book
      function finish(value:unknown){
        try {
          next=upgrade((value??empty()) as Parameters<typeof upgrade>[0])
          if(edit) {next=edit(next);books.put(next,target)}
        } catch(e) {tx.abort();reject(e)}
      }
      get.onsuccess=()=>{
        if(get.result!==undefined) return finish(get.result)
        const prior=books.get('v2:'+key)
        prior.onsuccess=()=>{
          if(prior.result!==undefined)return finish(prior.result)
          const legacy=books.get(key)
          legacy.onsuccess=()=>finish(legacy.result)
        }
      }
      tx.oncomplete=()=>resolve(next)
      tx.onabort=()=>reject(tx.error??Error('Penyimpanan gagal.'))
    })
  } finally {db.close()}
}
