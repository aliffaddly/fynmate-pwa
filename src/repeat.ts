import {today,makeEntry,queue,parseAmount,type Book,type Schedule,type Entry} from './ledger.ts'

export function calendarDate(day:string){
  return /^\d{4}-\d\d-\d\d$/.test(day)&&day>='0001-01-01'&&today(new Date(day+'T12:00:00'))===day
}
export function occurrence(s:Schedule,index:number){
  const date=new Date(s.start+'T12:00:00')
  if(s.frequency==='week')date.setDate(date.getDate()+7*index)
  else {
    // Always use the original day; clamping February must not move March.
    const anchor=date.getDate()
    date.setMonth(date.getMonth()+index+1,0)
    date.setDate(Math.min(anchor,date.getDate()))
  }
  return today(date)
}
export type Due={id:string;day:string;rule:Schedule}
export function dueItems(b:Book,until=today(),limit=50){
  const seen=new Set(b.entries.map(e=>e.id)), due:Due[]=[]
  for(const rule of b.schedules){
    if(rule.state!=='active')continue
    for(let i=0,count=0;count<limit;i++){
      const day=occurrence(rule,i)
      if(day.length!==10||day>until)break
      const id='r:'+rule.id+':'+day
      if(!seen.has(id)){due.push({id,day,rule});count++}
    }
  }
  return due.sort((a,b)=>a.day.localeCompare(b.day)).slice(0,limit)
}
export function setSchedule(b:Book,rule:Schedule){
  if(!calendarDate(rule.start)||rule.start<'1900-01-01'||!['week','month'].includes(rule.frequency)||!['active','paused','archived'].includes(rule.state))throw Error('Periksa tanggal dan frekuensi.')
  if(parseAmount(String(rule.amount))!==rule.amount||rule.note.length>120)throw Error('Periksa nominal dan catatan.')
  const old=b.schedules.find(s=>s.id===rule.id)
  if(rule.state==='active'){
    if(!b.wallets.some(w=>w.id===rule.wallet&&!w.archived)||!b.categories.some(c=>c.id===rule.category&&!c.archived&&c.kind===rule.kind))throw Error('Pilih dompet dan kategori aktif.')
    if(old&&old.state==='active'&&dueItems({...b,schedules:[old]}).length)throw Error('Tinjau jadwal jatuh tempo sebelum mengubahnya.')
  }
  return queue(b,{table:'schedules',value:rule})
}
export function resolveDue(b:Book,item:Due,skip:boolean){
  const due=dueItems(b).find(d=>d.id===item.id)
  if(!due||JSON.stringify(due.rule)!==JSON.stringify(item.rule))throw Error('Jadwal berubah. Tinjau kembali.')
  const s=due.rule
  const row:Entry=skip?{id:due.id,kind:s.kind,wallet:s.wallet,to:'',day:due.day,category:s.category,note:s.note,amount:s.amount,created:Date.now(),voided:true,skipped:true}:
    {...makeEntry(b,s.kind,String(s.amount),due.day,s.category,s.note,s.wallet),id:due.id}
  return {...queue(b,{table:'entries',value:row},true),undo:skip?b.undo:row.id}
}
