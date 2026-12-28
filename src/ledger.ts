export const categories = {
  out: ['Makanan & Minuman','Transportasi','Belanja','Kesehatan','Lainnya'],
  in: ['Gaji','Freelance','Hadiah','Lainnya']
}
export type Flow = keyof typeof categories
export type Kind = Flow|'move'
export const walletTypes={cash:'Tunai',bank:'Bank',digital:'E-wallet'}
export const colors=['#cefa53','#c3adff','#ffa695','#9ae1f5','#ffd263','#a3e7c3']
export const glyphs={Coffee:'Makanan',Bus:'Transportasi',ShoppingBag:'Belanja',Heart:'Kesehatan',Tag:'Lainnya',BriefcaseBusiness:'Kerja',Gift:'Hadiah',BookOpen:'Buku',Music:'Musik',Plane:'Perjalanan',Gamepad2:'Gim',Bike:'Sepeda'}
export type Wallet={id:string; name:string; opening:number; type:keyof typeof walletTypes; archived:boolean}
export type Category={id:string; kind:Flow; name:string; glyph:keyof typeof glyphs; color:string; archived:boolean}
export type Budget={id:string; month:string; category:string; limit:number; removed:boolean; cycleDay?:number}
export type Entry = {
  id:string; kind:Kind; amount:number; category:string; note:string;
  day:string; created:number; voided:boolean; wallet:string; to:string; batch?:string; skipped?:boolean
}
export type Schedule={id:string; kind:Flow; amount:number; category:string; wallet:string; note:string; start:string; frequency:'week'|'month'; state:'active'|'paused'|'archived'}
export type Snapshot={wallets:Wallet[]; categories:Category[]; budgets:Budget[]; entries:Entry[]; schedules:Schedule[]}
export type Remote=Snapshot & {epoch?:string; revision?:number}
type Mutation = {[K in keyof Snapshot]:{table:K; value:Snapshot[K][number]}}[keyof Snapshot]
export type Change=Mutation & {op:string; first?:boolean}
export type Book=Remote & {version:2; pending:Change[]; undo:string|null}
type LegacyEntry=Omit<Entry,'wallet'|'to'>
type Legacy={wallet:Pick<Wallet,'name'|'opening'>|null; entries:LegacyEntry[]; pending:LegacyEntry[]; undo:string|null}

export function empty():Book {
  const starters:Category[]=[]
  for(const kind of ['out','in'] as const){
    for(const name of categories[kind]){
      const glyph=Object.keys(glyphs)[starters.length] as keyof typeof glyphs
      starters.push({id:kind+':'+name,kind,name,glyph:kind==='out'?glyph:name==='Hadiah'?'Gift':name==='Lainnya'?'Tag':'BriefcaseBusiness',color:colors[starters.length%colors.length],archived:false})
    }
  }
  return {version:2,wallets:[],entries:[],categories:starters,budgets:[],schedules:[],pending:[],undo:null}
}

export function upgrade(old:Legacy|Book):Book {
  if('version' in old) return old.schedules?old:{...old,schedules:[]}
  const b=empty()
  if(old.wallet) b.wallets.push({...old.wallet,id:'main',type:'cash',archived:false})
  const convert=(row:LegacyEntry):Entry=>{
    const category=row.kind+':'+row.category
    if(row.kind!=='move' && !b.categories.some(c=>c.id===category)) b.categories.push({id:category,kind:row.kind,name:row.category,glyph:'Tag',color:colors[0],archived:false})
    return {...row,wallet:'main',to:'',category}
  }
  b.entries=old.entries.map(convert)
  b.pending=old.pending.map(e=>({op:crypto.randomUUID(),table:'entries',value:convert(e)}))
  b.undo=old.undo
  return b
}
export function today(now=new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`
}
export function rupiah(value:number) {
  return (value<0?'−':'')+'Rp'+Math.abs(value).toLocaleString('id-ID')
}
export function parseAmount(raw:string, opening=false) {
  const str=raw.trim().replace(/^Rp\s*/i,'')
  if(!/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(str)) throw Error('Gunakan rupiah bulat, misalnya 25.000.')
  const amount=Number(str.replaceAll('.',''))
  if(amount>999999999999 || (!opening && amount===0)) throw Error(`Nominal harus ${opening?'0':'1'} sampai 999.999.999.999.`)
  return amount
}
export function makeEntry(b:Book,kind:Kind,raw:string,day:string,category:string,note:string,wallet='main',to='',previous?:Entry):Entry {
  if(note.trim().length>120) throw Error('Catatan maksimal 120 karakter.')
  if(!/^\d{4}-\d\d-\d\d$/.test(day) || day<'0001-01-01' || day>today() || today(new Date(day+'T12:00:00'))!==day) throw Error('Pilih tanggal yang valid hingga hari ini.')
  const row={...previous,id:previous?.id??crypto.randomUUID(),kind,amount:parseAmount(raw),day,category:kind==='move'?'':category,note:note.trim(),wallet,to:kind==='move'?to:'',
    created:previous?.created??b.entries.reduce((n,e)=>Math.max(n,e.created+1),Date.now()),voided:false}
  validateEntry(b,row,previous)
  return row
}
function validateEntry(b:Book,e:Entry,old?:Entry){
  const validWallet=(id:string,prev?:string)=>b.wallets.some(w=>w.id===id && (!w.archived || prev===id))
  if(!validWallet(e.wallet,old?.wallet)) throw Error('Pilih dompet aktif.')
  if(e.kind==='move'){
    if(!validWallet(e.to,old?.to) || e.wallet===e.to || e.category) throw Error('Pilih dua dompet yang berbeda.')
  }else if(e.to || !b.categories.some(c=>c.id===e.category && c.kind===e.kind && (!c.archived || old?.category===c.id))) throw Error('Pilih kategori yang sesuai.')
}
function safe(n:number) {
  if(!Number.isSafeInteger(n)) throw Error('Total di luar batas aman.')
  return n
}
export function balances(b:Snapshot){
  const values=new Map(b.wallets.map(w=>[w.id,w.opening]))
  function add(id:string,n:number){
    const value=values.get(id)
    if(value===undefined) throw Error('Dompet transaksi tidak ditemukan.')
    values.set(id,safe(value+n))
  }
  for(const e of b.entries) {
    if(e.voided) continue
    add(e.wallet,e.kind==='in'?e.amount:-e.amount)
    if(e.kind==='move') add(e.to,e.amount)
  }
  return values
}
export function sum(values:Iterable<number>){let n=0;for(const v of values)n=safe(n+v);return n}
export function totals(b:Snapshot,month:string){
  const result={balance:sum(balances(b).values()),in:0,out:0}
  for(const e of b.entries) if(!e.voided && e.kind!=='move' && e.day.slice(0,7)===month) result[e.kind]=safe(result[e.kind]+e.amount)
  return result
}
export function active(b:Book) { return b.entries.filter(e=>!e.voided).sort((a,c)=>c.created-a.created || c.id.localeCompare(a.id)) }
function replace<T extends {id:string}>(rows:T[],value:T){
  return rows.some(r=>r.id===value.id)?rows.map(r=>r.id===value.id?value:r):[...rows,value]
}
function apply(b:Book,change:Mutation):Book {
  switch(change.table){
    case 'wallets':return {...b,wallets:replace(b.wallets,change.value)}
    case 'categories':return {...b,categories:replace(b.categories,change.value)}
    case 'budgets':return {...b,budgets:replace(b.budgets,change.value)}
    case 'schedules':return {...b,schedules:replace(b.schedules,change.value)}
    case 'entries':return b.entries.some(e=>e.id===change.value.id && e.voided)?b:{...b,entries:replace(b.entries,change.value)}
  }
}
export function queue(b:Book,change:Mutation,first=false):Book {
  const next=apply(b,change)
  if(change.table==='entries' || change.table==='wallets') totals(next,change.table==='entries'?change.value.day.slice(0,7):today().slice(0,7))
  return {...next,pending:[...b.pending,{...change,op:crypto.randomUUID(),first}]}
}
export function save(b:Book,e:Entry,original?:Entry):Book {
  const old=b.entries.find(row=>row.id===e.id)
  if(old && !original) return b
  if(original && (!old || old.voided || !sameEntry(old,original))) throw Error('Transaksi berubah. Buka kembali sebelum menyimpan.')
  validateEntry(b,e,old)
  const next=queue(b,{table:'entries',value:e})
  return {...next,undo:old?null:e.id}
}
function sameEntry(a:Entry,b:Entry){return (Object.keys(a) as (keyof Entry)[]).every(k=>a[k]===b[k])}
export function removeEntry(b:Book,id:string){
  const row=b.entries.find(e=>e.id===id && !e.voided)
  if(!row)return b
  return {...queue(b,{table:'entries',value:{...row,voided:true}}),undo:b.undo===id?null:b.undo}
}
export function undo(b:Book,id:string):Book {
  return b.undo===id?removeEntry(b,id):b
}
function checkName(name:string,others:{id:string;name:string}[],id:string){
  if(!name.trim() || name.length>48) throw Error('Nama harus berisi 1 sampai 48 karakter.')
  if(others.some(x=>x.id!==id && x.name.toLowerCase()===name.trim().toLowerCase())) throw Error('Nama sudah dipakai.')
}
export function putWallet(b:Book,w:Wallet){
  checkName(w.name,b.wallets,w.id)
  if(!(Object.hasOwn(walletTypes,w.type)) || parseAmount(String(w.opening),true)!==w.opening) throw Error('Periksa jenis dan saldo awal.')
  if(w.archived && !b.wallets.some(o=>o.id!==w.id && !o.archived))throw Error('Sisakan satu dompet aktif.')
  return queue(b,{table:'wallets',value:{...w,name:w.name.trim()}})
}
export function putCategory(b:Book,c:Category){
  checkName(c.name,b.categories.filter(o=>o.kind===c.kind),c.id)
  if(!Object.hasOwn(categories,c.kind)||!Object.hasOwn(glyphs,c.glyph)||!colors.includes(c.color)||b.categories.some(o=>o.id===c.id&&o.kind!==c.kind))throw Error('Periksa jenis, ikon, dan warna kategori.')
  return queue(b,{table:'categories',value:{...c,name:c.name.trim()}})
}
export function putBudget(b:Book,month:string,category:string,limit:number,mode:'new'|'edit'|'remove'='new',anchorDay?:number){
  const id=month+':'+category
  const old=b.budgets.find(o=>o.id===id&&!o.removed)
  const calendar=/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(month)
  const custom=/^(?!0000)\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(month)&&today(new Date(month+'T12:00:00'))===month
  if((!calendar&&!custom)|| !b.categories.some(c=>c.kind==='out'&&c.id===category&&(!c.archived||old))) throw Error('Periksa periode dan kategori pengeluaran.')
  if(mode==='new' && old)throw Error('Kategori ini sudah memiliki anggaran bulan tersebut.')
  if(mode!=='new' && !old)throw Error('Anggaran sudah dihapus.')
  if(parseAmount(String(limit))!==limit)throw Error('Batas tidak valid.')
  const cycleDay=custom?(old?.cycleDay??anchorDay??Number(month.slice(-2))):undefined
  if(cycleDay!==undefined&&(!Number.isInteger(cycleDay)||cycleDay<1||cycleDay>31))throw Error('Tanggal mulai siklus tidak valid.')
  const next=queue(b,{table:'budgets',value:{id,month,category,limit,removed:mode==='remove',...(cycleDay?{cycleDay}:{})}})
  sum(next.budgets.filter(x=>x.month===month&&!x.removed).map(x=>x.limit))
  return next
}
function monthLength(year:number,month:number){return new Date(Date.UTC(year,month,0)).getUTCDate()}
function dateKey(year:number,month:number,day:number){
  const normalizedYear=year+Math.floor((month-1)/12),normalizedMonth=((month-1)%12+12)%12+1
  return `${String(normalizedYear).padStart(4,'0')}-${String(normalizedMonth).padStart(2,'0')}-${String(Math.min(day,monthLength(normalizedYear,normalizedMonth))).padStart(2,'0')}`
}
function addDays(day:string,amount:number){
  const date=new Date(day+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+amount)
  return date.toISOString().slice(0,10)
}
export function budgetCycleDay(b:Snapshot){
  const row=b.budgets.filter(x=>x.month.length===10).sort((a,c)=>c.month.localeCompare(a.month))[0]
  return row?.cycleDay??(row?Number(row.month.slice(-2)):1)
}
export function currentBudgetPeriod(day:string,cycleDay:number){
  const [year,month,date]=day.split('-').map(Number)
  const start=dateKey(year,month,cycleDay)
  return day>=start?start:dateKey(year,month-1,cycleDay)
}
export function shiftBudgetPeriod(period:string,direction:number,cycleDay=Number(period.slice(-2))){
  if(period.length===7){
    const [year,month]=period.split('-').map(Number)
    return dateKey(year,month+direction,1).slice(0,7)
  }
  const [year,month]=period.slice(0,7).split('-').map(Number)
  return dateKey(year,month+direction,cycleDay)
}
export function budgetPeriodRange(b:Snapshot,period:string,anchorDay?:number){
  if(period.length===7){
    const [year,month]=period.split('-').map(Number)
    return {start:period+'-01',end:addDays(dateKey(year,month+1,1),-1)}
  }
  const row=b.budgets.find(x=>x.month===period)
  const cycleDay=anchorDay??row?.cycleDay??budgetCycleDay(b)
  return {start:period,end:addDays(dateKey(Number(period.slice(0,4)),Number(period.slice(5,7))+1,cycleDay),-1)}
}
export function budgetDaysRemaining(b:Snapshot,period:string,day=today(),anchorDay?:number){
  const {start,end}=budgetPeriodRange(b,period,anchorDay)
  if(day>end)return 0
  const from=day<start?start:day
  return Math.floor((Date.parse(end+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86400000)+1
}
export function budgetPeriodLabel(b:Snapshot,period:string){
  const {start,end}=budgetPeriodRange(b,period)
  const format=(day:string)=>new Date(day+'T12:00:00').toLocaleDateString('id-ID',{day:'numeric',month:'short',year:'numeric'})
  return `${format(start)} – ${format(end)}`
}
export function spending(b:Snapshot,month:string){
  const byCategory=new Map<string,number>()
  const {start,end}=budgetPeriodRange(b,month)
  for(const e of b.entries) if(!e.voided && e.kind==='out' && e.day>=start && e.day<=end) byCategory.set(e.category,safe((byCategory.get(e.category)??0)+e.amount))
  return byCategory
}
export function progress(b:Snapshot,month:string){
  const amounts=spending(b,month)
  return b.budgets.filter(x=>x.month===month&&!x.removed).map(x=>{
    const spent=amounts.get(x.category)??0
    const percent=spent/x.limit*100
    const status=spent>x.limit?'Terlewati':spent===x.limit?'Batas tercapai':percent>=80?'Hampir habis':'Aman'
    return {...x,spent,remaining:x.limit-spent,percent,status}
  })
}
// Only acknowledge operations that actually went out in this request. Replay newer
// local writes over the response so an in-flight save cannot reverse an Undo.
export function reconcile(b:Book,remote:Remote,sent:Change[]):Book {
  if(!remote.schedules&&remote.epoch===undefined)remote={...remote,schedules:[]}
  if(!Array.isArray(remote.schedules))throw Error('Data jadwal belum lengkap.')
  if(remote.epoch&&remote.epoch!==(b.epoch??'initial')){
    if(b.pending.length)throw Error('RESTORE_CONFLICT')
    b={...empty(),categories:[]}
  }
  if(![remote.wallets,remote.categories,remote.budgets,remote.entries].every(Array.isArray))throw Error('Format data tidak didukung.')
  // The server retains archived and voided rows. Missing IDs mean the snapshot
  // is incomplete, unless the row was just created locally during this request.
  for(const table of ['wallets','categories','budgets','entries','schedules'] as const){
    const ids=new Set(remote[table].map(row=>row.id))
    if(sent.some(c=>c.table===table&&!ids.has(c.value.id)))throw Error('Perubahan belum dikonfirmasi server.')
    for(const c of b.pending)if(c.table===table)ids.add(c.value.id)
    if(b[table].some(row=>!ids.has(row.id)))throw Error('Data server belum lengkap.')
  }
  const ack=new Set(sent.map(c=>c.op))
  const pending=b.pending.filter(c=>!ack.has(c.op))
  let next:Book={...remote,version:2,pending,undo:b.undo}
  for(const change of pending) next=apply(next,change)
  if(!next.entries.some(e=>e.id===next.undo && !e.voided)) next.undo=null
  totals(next,today().slice(0,7))
  return next
}
