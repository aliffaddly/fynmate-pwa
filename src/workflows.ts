import {active,balances,parseAmount,rupiah,today,totals,type Book,type Flow,type Schedule} from './ledger.ts'
import {esc,btn,icon,label,option,walletName,filtered,type Filters} from './views.ts'
import {dueItems,resolveDue,setSchedule,type Due} from './repeat.ts'
import {backup,csvExport,importRows,parseStatement,readBackup,reviewStatement,type Mapping,type PreviewRow} from './files.ts'
import {tr} from './locale.ts'

const categorySelect=(b:Book,k:Flow,selected?:string)=>b.categories.filter(c=>c.kind===k&&!c.archived).map(c=>option(c.id,c.name,selected)).join('')
const activeWallets=(b:Book,selected?:string)=>`<label>Dompet<select name="wallet" required>${b.wallets.filter(w=>!w.archived).map(w=>option(w.id,w.name,selected)).join('')}</select></label>`
const dropdown=(name:string,title:string,items:string,extra='')=>`<label>${title}<select name="${name}" ${extra}>${items}</select></label>`
const send=(name:string)=>`<button class="primary">${name}</button>`
const fileField=(name:string,ext:string)=>`<label>${name}<input type="file" name="file" accept=".${ext}" required></label>`
function download(name:string,text:string,type:string){
  const url=URL.createObjectURL(new Blob([text],{type})),link=document.createElement('a')
  link.href=url;link.download=`fynmate-${today()}-${name}`;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000)
}
async function readFile(data:FormData,limit:number){
  const file=data.get('file')
  if(!(file instanceof File)||!file.size||file.size>limit)throw Error('Berkas kosong atau terlalu besar.')
  try{return new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())}catch{throw Error('Gunakan berkas UTF-8.')}
}
export function repeatView(b:Book){
  const due=dueItems(b)
  const rows=due.map(({rule:s,id,day})=>btn('due',`${icon('CalendarDays')}<span>${esc(s.note)||label(s.kind)}<small>${day} &middot; ${walletName(b,s.wallet)}</small></span><b>${rupiah(s.amount)}</b>`,id,'entry')).join('')
  return `<div class="title between"><h1>Transaksi rutin</h1>${btn('newSchedule',icon('Plus')+'Buat jadwal','','primary compact')}</div>
    <h2 class="section">Jatuh tempo</h2>${rows||'<p class="empty">Tidak ada yang perlu ditinjau.</p>'}
    <h2 class="section">Semua jadwal</h2>`+b.schedules.map(s=>btn('editSchedule',`${icon('Repeat2')}<span>${esc(s.note)||label(s.kind)}<small>${tr(s.frequency==='week'?'Mingguan':'Bulanan')} &middot; ${s.start} &middot; ${tr(s.state==='active'?'Aktif':s.state==='paused'?'Dijeda':'Diarsipkan')}</small></span><b>${rupiah(s.amount)}</b>`,s.id,'entry')).join('')
}
function scheduleForm(b:Book,kind:Flow,s?:Schedule){
  const states=s?btn('toggleSchedule',s.state==='active'?'Jeda':'Aktifkan kembali',s.id)+(s.state!=='archived'?btn('archiveSchedule','Arsipkan',s.id):''):''
  return `<form data-form="schedule" data-id="${s?.id??''}"><input type="hidden" name="kind" value="${kind}">
    <label>Nominal (Rp)<input name="raw" inputmode="numeric" required value="${s?.amount??''}"></label>${activeWallets(b,s?.wallet)}
    ${dropdown('category','Kategori',categorySelect(b,kind,s?.category),'required')}
    ${dropdown('frequency','Frekuensi',option('month',tr('Bulanan'),s?.frequency)+option('week',tr('Mingguan'),s?.frequency))}
    <label>Mulai<input type="date" min="1900-01-01" name="start" required value="${s?.start??today()}"></label>
    <label>Catatan (opsional)<input name="note" maxlength="120" value="${esc(s?.note??'')}"></label>
    ${send('Simpan jadwal')}${states}</form>`
}
function mappingForm(b:Book,rows:string[][]){
  const column=(key:string,title:string,match:RegExp,fallback:number)=>{
    const found=rows[0].findIndex(h=>match.test(h)),selected=String(found<0?fallback:found)
    return dropdown(key,title,rows[0].map((name,i)=>option(String(i),`${i+1}. ${name.slice(0,45)}`,selected)).join(''))
  }
  return `<form data-form="map">${activeWallets(b)}${column('date','Tanggal',/tanggal|date/i,0)}${column('note','Deskripsi',/note|desc|catatan|keterangan|uraian/i,1)}
    <label>Format tanggal<select name="format" required><option value="">Pilih format</option><option value="ymd">YYYY-MM-DD</option><option value="dmy">DD/MM/YYYY</option><option value="mdy">MM/DD/YYYY</option></select></label>
    <label>Format angka<select name="numbers" required><option value="">Pilih format</option><option value="plain">25000</option><option value="id">25.000,00</option><option value="en">25,000.00</option></select></label>
    <label>Arah transaksi<select name="mode" required><option value="">Pilih format</option><option value="income">Positif = masuk</option><option value="expense">Positif = keluar</option><option value="split">Debit / kredit</option></select></label>
    <div data-columns="signed">${column('amount','Nominal',/amount|nominal|jumlah/i,2)}</div>
    <div data-columns="split" hidden>${column('debit','Debit',/debit|debet/i,2)}${column('credit','Kredit',/credit|kredit/i,3)}</div>
    ${send('Tinjau transaksi')}</form>`
}
function reviewForm(b:Book,rows:PreviewRow[]){
  const lines=rows.map(({entry:e,error,duplicate,transfer,number},i)=>{
    if(!e)return `<p class="warn">#${number}: ${esc(tr(error!))}</p>`
    return `<div class="csv-row"><label class="tick"><input type="checkbox" name="pick${i}" ${duplicate||transfer?'':'checked'}><span>#${number} ${esc(e.note)}<small>${e.day} &middot; ${label(e.kind)} &middot; ${rupiah(e.amount)}</small></span></label>
      ${duplicate?'<p class="warn">Kemungkinan duplikat</p>':''}${transfer?'<p class="warn">Kemungkinan transfer</p>':''}
      ${dropdown('cat'+i,'Kategori',categorySelect(b,e.kind as Flow,e.category))}</div>`
  }).join('')
  return `<form data-form="import"><p>${walletName(b,rows.find(r=>r.entry)?.entry?.wallet??'')}</p><small>Jangan centang transfer internal. Catat sebagai satu transfer.</small>
    ${lines}<div class="review-footer">${send('Impor pilihan')}</div>${btn('remap','Kembali')}</form>`
}
type Actions={raw:()=>Book; display:()=>Book; filters:()=>Filters; show:(title:string,body:string)=>void; navigate:(target:string)=>void; persist:(edit:(b:Book)=>Book)=>Promise<void>; restore:(next:Book,previous:Book)=>Promise<void>; cloud:boolean}
export function workflows(a:Actions){
  const {show,persist,display,raw}=a
  let rows:string[][]=[],preview:PreviewRow[]=[],candidate:Book|undefined,before:Book|undefined,decision:Due|undefined
  function clear(){rows=[];preview=[];candidate=before=undefined;decision=undefined}
  async function click(go:string,id:string){
    const b=raw(),d=display()
    switch(go){
      case 'repeat':a.navigate('repeat');break
      case 'newSchedule':show('Buat jadwal',btn('scheduleIn',icon('ArrowDownLeft')+'Uang masuk','','primary')+btn('scheduleOut',icon('ArrowUpRight')+'Uang keluar','','purple'));break
      case 'scheduleIn':case 'scheduleOut':case 'editSchedule':{
        const s=b.schedules.find(x=>x.id===id),kind=s?.kind??(go==='scheduleIn'?'in':'out')
        show(label(kind),scheduleForm(d,kind,s));break
      }
      case 'toggleSchedule':case 'archiveSchedule':await persist(current=>{
        const s=current.schedules.find(x=>x.id===id)!
        return setSchedule(current,{...s,state:go==='archiveSchedule'?'archived':s.state==='active'?'paused':'active'})
      });break
      case 'due':{
        decision=dueItems(b).find(item=>item.id===id)
        if(!decision)throw Error('Jadwal berubah. Tinjau kembali.')
        const {rule:s,day}=decision
        const balance=balances(b).get(s.wallet)!+(s.kind==='in'?s.amount:-s.amount)
        show('Tinjau jatuh tempo',`<h3>${label(s.kind)} &middot; ${rupiah(s.amount)}</h3><p>${esc(s.note)}</p><p>${day} &middot; ${walletName(b,s.wallet)} &middot; ${esc(d.categories.find(c=>c.id===s.category)!.name)}</p>
          <strong>${tr('Saldo setelahnya')}: ${rupiah(balance)}</strong>${balance<0?'<p class="warn">Saldo dompet akan negatif.</p>':''}`+btn('post','Simpan transaksi',id,'primary')+btn('skip','Lewati tanggal ini',id));break
      }
      case 'post':case 'skip':{
        const item=decision
        if(item?.id===id)await persist(current=>resolveDue(current,item,go==='skip'))
        break
      }
      case 'files':show('Impor / ekspor',btn('csv',icon('FileSpreadsheet')+'Impor CSV','','primary')+btn('export',icon('Download')+'Ekspor semua transaksi')+
        (Object.values(a.filters()).some(Boolean)?btn('filtered',icon('Download')+'Ekspor hasil filter'):'')+btn('backup',icon('Download')+'Unduh cadangan JSON')+btn('restore','Pulihkan cadangan')+'<small>Cadangan tidak dienkripsi. Simpan di tempat aman.</small>');break
      case 'export':case 'filtered':download('transactions.csv',csvExport(d,go==='filtered'?filtered(d,a.filters()):active(d)),'text/csv;charset=utf-8');break
      case 'backup':download('backup.json',backup(b),'application/json');break
      case 'csv':show('Impor CSV',`<form data-form="csv">${fileField('CSV · UTF-8 · 1 MB · 500 '+tr('baris'),'csv')}<label>Pemisah<select name="sep"><option value=",">,</option><option value=";">;</option></select></label><small>Baris pertama harus berisi judul kolom.</small>${a.cloud?'<small>Hanya transaksi yang disetujui akan disinkronkan.</small>':''}${send('Pilih kolom')}</form>`);break
      case 'remap':show('Pilih kolom',mappingForm(d,rows));break
      case 'restore':show('Pulihkan cadangan',`<form data-form="restore">${fileField('JSON · 15 MB','json')}${send('Tinjau cadangan')}</form>`);break
      default:return false
    }
    return true
  }
  async function submit(form:string,id:string,data:FormData){
    const val=(k:string)=>String(data.get(k)??'').trim()
    switch(form){
      case 'schedule':{
        const prior=raw().schedules.find(s=>s.id===id)
        const rule:Schedule={id:id||crypto.randomUUID(),kind:val('kind') as Flow,wallet:val('wallet'),category:val('category'),frequency:val('frequency') as Schedule['frequency'],start:val('start'),note:val('note'),amount:parseAmount(val('raw')),state:prior?.state??'active'}
        await persist(b=>setSchedule(b,rule));break
      }
      case 'csv':rows=parseStatement(await readFile(data,1048576),val('sep'));show('Pilih kolom',mappingForm(display(),rows));break
      case 'map':{
        const map:Mapping={wallet:val('wallet'),date:+val('date'),note:+val('note'),amount:+val('amount'),debit:+val('debit'),credit:+val('credit'),format:val('format') as Mapping['format'],numbers:val('numbers') as Mapping['numbers'],mode:val('mode') as Mapping['mode']}
        preview=reviewStatement(raw(),rows,map);show('Tinjau transaksi',reviewForm(display(),preview));break
      }
      case 'import':{
        const selected=new Map<number,string>()
        preview.forEach((_,i)=>{if(data.has('pick'+i))selected.set(i,val('cat'+i))})
        const count=preview.length,invalid=preview.filter(p=>!p.entry).length
        await persist(b=>importRows(b,preview,selected))
        clear()
        a.navigate('history');show('Impor selesai',`<p>${selected.size} ${tr('diimpor')} · ${count-selected.size-invalid} ${tr('dilewati')} · ${invalid} ${tr('tidak valid')}</p>`+btn('close','Tutup','','primary'));break
      }
      case 'restore':{
        candidate=readBackup(await readFile(data,15*1024*1024));before=raw()
        const counts=(b:Book)=>`<p>${b.wallets.length} ${tr('dompet')} · ${active(b).length} ${tr('transaksi')} · ${b.schedules.length} ${tr('jadwal')} · ${b.budgets.filter(x=>!x.removed).length} ${tr('anggaran')}</p><strong>${rupiah(totals(b,today().slice(0,7)).balance)}</strong>`
        show('Tinjau cadangan','<h3>Sekarang</h3>'+counts(before)+'<h3>Cadangan</h3>'+counts(candidate)+btn('backup','Unduh cadangan JSON')+`<form data-form="replace"><label class="tick"><input type="checkbox" name="confirm" required><span>${a.cloud?'Ganti seluruh buku akun ini di semua perangkat.':'Ganti seluruh buku demo ini.'}</span></label>${send('Ganti dan pulihkan')}</form>`);break
      }
      case 'replace':if(candidate&&before&&data.has('confirm'))await a.restore(candidate,before);break
    }
  }
  return {click,submit,clear}
}
