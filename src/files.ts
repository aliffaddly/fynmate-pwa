import {active,empty,makeEntry,parseAmount,save,today,totals,colors,glyphs,walletTypes,sum,type Entry,type Book,type Snapshot,type Flow} from './ledger.ts'
import {calendarDate} from './repeat.ts'

export type Mapping={wallet:string; date:number; note:number; amount:number; debit:number; credit:number; format:'ymd'|'dmy'|'mdy'; numbers:'id'|'en'|'plain'; mode:'income'|'expense'|'split'}
export type PreviewRow={number:number; error?:string; entry?:Entry; duplicate?:boolean; transfer?:boolean}

// Bounded UTF-8 statement dialect. Reject malformed quoting rather than guessing
// where a transaction ends. The first non-empty record contains the headers.
export function parseStatement(text:string,delimiter=',' ){
  if(![',',';'].includes(delimiter)||text.length>1048576||text.includes('\0'))throw Error('CSV tidak valid atau terlalu besar.')
  const rows:string[][]=[]
  let row:string[]=[],field='',quoted=false,after=false
  const input=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')+'\n'
  for(let i=0;i<input.length;i++){
    const ch=input[i]
    if(quoted){
      if(ch!=='"')field+=ch
      else if(input[i+1]==='"'){field+='"';i++}
      else {quoted=false;after=true}
    }else if(ch===delimiter||ch==='\n'){
      row.push(field.trim());field='';after=false
      if(row.length>64)throw Error('Maksimal 500 transaksi dan 64 kolom.')
      if(ch==='\n'){
        if(row.some(Boolean))rows.push(row)
        if(rows.length>501)throw Error('Maksimal 500 transaksi dan 64 kolom.')
        row=[]
      }
    }else if(after||ch==='"'&&field)throw Error('Tanda kutip CSV tidak valid.')
    else if(ch==='"')quoted=true
    else field+=ch
  }
  if(quoted||rows.length<2||rows[0].length<3)throw Error('Periksa judul kolom, pemisah, dan jumlah baris.')
  return rows
}
function csvDay(raw:string,format:Mapping['format']){
  const parts=raw.split(/[-/]/)
  if(parts.length!==3||!parts.every(x=>/^\d+$/.test(x)))throw Error('Tanggal tidak valid.')
  const [year,month,day]=format==='ymd'?parts:format==='dmy'?[parts[2],parts[1],parts[0]]:[parts[2],parts[0],parts[1]]
  return `${year}-${month.padStart(2,'0')}-${day.padStart(2,'0')}`
}
function csvMoney(raw:string,format:Mapping['numbers']){
  const value=raw.replace(/^Rp\s*/i,'')
  const valid=format==='plain'?/^\d+$/:format==='id'?/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,0{1,2})?$/:/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.0{1,2})?$/
  if(!valid.test(value))throw Error('Nominal bukan rupiah bulat.')
  return parseAmount(value.split(format==='id'?',':'.')[0].replace(/[.,]/g,''),true)
}
function fingerprint(e:Entry){return JSON.stringify([e.wallet,e.day,e.kind,e.amount,e.note.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ')])}
export function reviewStatement(b:Book,rows:string[][],m:Mapping):PreviewRow[]{
  if(!['income','expense','split'].includes(m.mode)||!['plain','en','id'].includes(m.numbers)||!['ymd','mdy','dmy'].includes(m.format))throw Error('Pilih format')
  const columns=[m.date,m.note,...m.mode==='split'?[m.debit,m.credit]:[m.amount]]
  if(new Set(columns).size!==columns.length||columns.some(i=>!Number.isInteger(i)||i<0||i>=rows[0].length))throw Error('Gunakan setiap kolom hanya sekali.')
  const known=new Set(active(b).map(fingerprint)),batch=crypto.randomUUID()
  const created=b.entries.reduce((n,e)=>Math.max(n,e.created+1),Date.now())
  const scratch={...b,entries:[]}
  return rows.slice(1).map((r,i)=>{
    const number=i+2
    try {
      if(r.length!==rows[0].length)throw Error('Jumlah kolom tidak sesuai.')
      const day=csvDay(r[m.date],m.format),note=r[m.note]
      let kind:Flow,amount:number
      if(m.mode==='split'){
        const debit=csvMoney(r[m.debit]||'0',m.numbers),credit=csvMoney(r[m.credit]||'0',m.numbers)
        if(Boolean(debit)===Boolean(credit))throw Error('Isi debit atau kredit saja.')
        kind=debit?'out':'in';amount=debit||credit
      }else{
        const value=r[m.amount]
        amount=csvMoney(value.replace(/^[+-]/,''),m.numbers)
        kind=value.startsWith('-')===(m.mode==='income')?'out':'in'
      }
      const choices=b.categories.filter(c=>!c.archived&&c.kind===kind)
      const category=choices.find(c=>c.id===kind+':Lainnya')??choices[0]
      if(!category)throw Error('Tidak ada kategori aktif.')
      const entry={...makeEntry(scratch,kind,String(amount),day,category.id,note,m.wallet),batch,created:created+i}
      const key=fingerprint(entry),duplicate=known.has(key)
      known.add(key)
      return {number,entry,duplicate,transfer:/\b(transfer|trf|pemindahbukuan)\b/i.test(note)}
    }catch(e){return {number,error:(e as Error).message}}
  })
}
export function importRows(b:Book,rows:PreviewRow[],selected:Map<number,string>){
  if(!selected.size)throw Error('Pilih minimal satu transaksi.')
  const existing=new Set(active(b).map(fingerprint))
  let next=b
  for(const [index,category] of selected){
    const row=rows[index],e=row?.entry
    if(!e||b.entries.some(x=>x.id===e.id)||(!row.duplicate&&existing.has(fingerprint(e))))throw Error('Data berubah. Tinjau CSV kembali.')
    next=save(next,{...e,category})
  }
  return {...next,undo:null}
}
export function csvExport(b:Book,entries=active(b)){
  const cell=(value:string)=>'"'+(/^[\s\uFEFF]*[=+@\-]|^[\t\r\n]/.test(value)?"'":'')+value.replaceAll('"','""')+'"'
  const wallet=(id:string)=>b.wallets.find(w=>w.id===id)?.name??''
  const rows=entries.map(e=>[e.day,e.note,e.kind,String(e.amount),wallet(e.wallet),wallet(e.to),b.categories.find(c=>c.id===e.category)?.name??'',e.batch??''])
  return '\uFEFF'+[['date','note','type','amount_idr','wallet','to_wallet','category','batch_id'],...rows].map(row=>row.map(cell).join(',')).join('\r\n')
}

export function snapshotOf({wallets,categories,budgets,entries,schedules}:Book):Snapshot{return {wallets,categories,budgets,entries,schedules}}
export function backup(b:Book){return JSON.stringify({format:'fynmate',version:3,data:snapshotOf(b)})}
function requireData(ok:unknown):asserts ok{if(!ok)throw Error('Data tidak valid atau versi tidak didukung.')}
const textOK=(s:unknown,n:number)=>typeof s==='string'&&s.length<=n&&!s.includes('\0')
const moneyOK=(n:number,opening=false)=>Number.isSafeInteger(n)&&n>=(opening?0:1)&&n<=999999999999
const uuidOK=(s:unknown)=>typeof s==='string'&&/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(s)
export function checkedData(input:unknown,allowEmpty=false):Book {
  const data=input as Snapshot
  requireData(data&&Object.keys(data).length===5)
  for(const key of ['wallets','categories','budgets','entries','schedules'] as const){
    const list=data[key]
    requireData(Array.isArray(list))
    const ids=new Set<string>()
    for(const row of list){
      requireData(row&&typeof row.id==='string'&&row.id.length>0&&!ids.has(row.id))
      const fields={wallets:'id name type opening archived',categories:'id kind name glyph color archived',budgets:'id month category limit removed cycleDay',schedules:'id kind wallet category amount start note frequency state',entries:'id kind amount category note day created voided wallet to batch skipped'}
      requireData(Object.keys(row).every(k=>fields[key].split(' ').includes(k)))
      ids.add(row.id)
    }
  }
  const b={...empty(),...data}
  requireData((allowEmpty&&!b.wallets.length)||b.wallets.some(w=>!w.archived))
  for(const w of b.wallets)requireData((w.id==='main'||uuidOK(w.id))&&textOK(w.name,48)&&w.name.trim()&&typeof w.archived==='boolean'&&typeof w.type==='string'&&Object.hasOwn(walletTypes,w.type)&&moneyOK(w.opening,true))
  const wallets=new Set(b.wallets.map(w=>w.id)),cats=new Map(b.categories.map(c=>[c.id,c.kind]))
  for(const c of b.categories)requireData((uuidOK(c.id)||c.id.startsWith(c.kind+':')&&textOK(c.id,64))&&['in','out'].includes(c.kind)&&textOK(c.name,48)&&c.name.trim()&&typeof c.archived==='boolean'&&typeof c.glyph==='string'&&Object.hasOwn(glyphs,c.glyph)&&colors.includes(c.color))
  const sums=new Map<string,number>()
  function accumulate(key:string,n:number){sums.set(key,sum([sums.get(key)??0,n]))}
  for(const x of b.budgets){
    const calendar=typeof x.month==='string'&&/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(x.month)
    const custom=typeof x.month==='string'&&/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(x.month)&&calendarDate(x.month)
    const cycleDay=x.cycleDay
    const validCycleDay=cycleDay===undefined||typeof cycleDay==='number'&&Number.isInteger(cycleDay)&&cycleDay>=1&&cycleDay<=31
    requireData((calendar||custom)&&x.id===x.month+':'+x.category&&cats.get(x.category)==='out'&&moneyOK(x.limit)&&typeof x.removed==='boolean'&&validCycleDay&&(!custom||typeof cycleDay==='number'))
    if(!x.removed)accumulate(x.month,x.limit)
  }
  const rules=new Set(b.schedules.map(s=>s.id))
  for(const s of b.schedules)requireData(uuidOK(s.id)&&['active','paused','archived'].includes(s.state)&&['week','month'].includes(s.frequency)&&typeof s.start==='string'&&calendarDate(s.start)&&s.start>='1900-01-01'&&moneyOK(s.amount)&&textOK(s.note,120)&&wallets.has(s.wallet)&&cats.has(s.category)&&cats.get(s.category)===s.kind)
  for(const e of b.entries){
    const recurring=e.id.startsWith('r:')&&e.id.length===49&&e.id[38]===':'&&rules.has(e.id.slice(2,38))&&calendarDate(e.id.slice(39))&&e.id.slice(39)<=today()
    requireData((recurring||uuidOK(e.id))&&(!('skipped' in e)||e.skipped===true&&e.voided&&recurring)&&(!('batch' in e)||uuidOK(e.batch)))
    requireData(Number.isSafeInteger(e.created)&&e.created>0&&e.created<=8640000000000000&&typeof e.voided==='boolean'&&moneyOK(e.amount)&&typeof e.day==='string'&&calendarDate(e.day)&&e.day<=today()&&textOK(e.note,120)&&wallets.has(e.wallet))
    requireData(e.kind==='move'?!recurring&&wallets.has(e.to)&&e.wallet!==e.to&&e.category==='':e.to===''&&cats.has(e.category)&&cats.get(e.category)===e.kind)
    if(!e.voided)accumulate(e.kind+e.day.slice(0,7),e.amount)
  }
  totals(b,today().slice(0,7))
  return b
}
export function readBackup(raw:string){
  let file
  try {file=JSON.parse(raw)}catch{throw Error('JSON tidak valid.')}
  requireData(file?.format==='fynmate'&&file.version===3)
  return checkedData(file.data)
}
