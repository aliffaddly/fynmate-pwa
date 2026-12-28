import icons from './icons.json'
import {dueItems} from './repeat.ts'
import {tr,locale} from './locale.ts'
import {active,balances,budgetDaysRemaining,budgetPeriodRange,colors,glyphs,progress,rupiah,spending,sum,today,totals,walletTypes,type Book,type Category,type Entry,type Kind} from './ledger.ts'

export const esc=(s:string)=>{
  const clean=s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
  // Preserve user labels even when they happen to match a translated UI string.
  return tr(clean)===clean?clean:`&#${clean.charCodeAt(0)};`+clean.slice(1)
}
export const icon=(id:keyof typeof icons)=>icons[id]
export const label=(kind:Kind)=>tr(kind==='move'?'Transfer':kind==='in'?'Uang masuk':'Uang keluar')
export const monthName=(month:string)=>new Date(month+'-01T12:00:00').toLocaleDateString(locale(),{month:'long',year:'numeric'})
export const tabs=[['home','Ringkasan','House'],['history','Riwayat','ReceiptText'],['budget','Anggaran','ChartPie'],['wallet','Dompet','Wallet']] as const
export const btn=(go:string,body:string,id='',style='')=>`<button type="button" class="${style}" data-go="${go}" data-id="${esc(id)}">${body}</button>`
export const option=(id:string,text:string,selected='')=>`<option value="${esc(id)}" ${id===selected?'selected':''}>${esc(text)}</option>`
export const walletName=(book:Book,id:string)=>esc(book.wallets.find(w=>w.id===id)?.name??'Dompet')
export const walletPath=(b:Book,e:Entry)=>walletName(b,e.wallet)+(e.to?' &rarr; '+walletName(b,e.to):'')
export const categoryName=(b:Book,e:Entry)=>e.kind==='move'?'Transfer':esc(b.categories.find(c=>c.id===e.category)?.name??'Lainnya')
const englishNames=new Map([
  ['Makanan & Minuman','Food & Drinks'],['Transportasi','Transport'],['Belanja','Shopping'],
  ['Kesehatan','Health'],['Lainnya','Other'],['Gaji','Salary'],['Freelance','Freelance'],['Hadiah','Gifts']
])
export function displayBook(book:Book,language:'id'|'en'):Book {
  if(language==='id')return book
  return {...book,categories:book.categories.map(c=>{
    const name=c.id===c.kind+':'+c.name?englishNames.get(c.name):undefined
    return name?{...c,name}:c
  })}
}
const badge=(c?:Category)=>`<span class="badge" style="background:${c&&colors.includes(c.color)?c.color:'#9ae1f5'}">${icon(c&&Object.hasOwn(glyphs,c.glyph)?c.glyph:'ArrowLeftRight')}</span>`
const title=(text:string,go:string,action:string)=>`<div class="between title"><h2>${text}</h2>${btn(go,action+icon('ArrowRight'),'','plain')}</div>`
const addButton=(go:string,text:string)=>btn(go,icon('Plus')+text,'','primary compact')
const line=(name:string,value:string)=>`<div class="line">${name}<b>${value}</b></div>`
const dateLabel=(day:string)=>new Date(day+'T12:00:00').toLocaleDateString(locale(),{day:'numeric',month:'short',year:'numeric'})
function rows(book:Book,list:Entry[]){
  if(!list.length) return '<div class="empty">'+icon('ReceiptText')+'Belum ada transaksi.</div>'
  return list.map(e=>{
    const category=book.categories.find(c=>c.id===e.category)
    const name=categoryName(book,e)
    const prefix=e.kind==='move'?'&harr; ':e.kind==='out'?'&minus;':'+'
    return btn('detail',`${badge(category)}<span><strong>${esc(e.note)||name}</strong>
      <small>${e.note?name+' &middot; ':''}${walletPath(book,e)}</small><small>${dateLabel(e.day)}</small></span>
      <b class="${e.kind}">${prefix}${rupiah(e.amount)}</b>`,e.id,'entry')
  }).join('')
}
function transactionTotals(list:Entry[]){
  return (['in','out','move'] as const).filter(kind=>list.some(e=>e.kind===kind))
    .map(kind=>`${label(kind)} ${rupiah(sum(list.filter(e=>e.kind===kind).map(e=>e.amount)))}`).join(' &middot; ')
}
function historyRows(book:Book,list:Entry[]){
  if(!list.length)return '<div class="empty">'+icon('ReceiptText')+'Belum ada transaksi.</div>'
  const days=new Map<string,Entry[]>()
  for(const entry of list)days.set(entry.day,[...(days.get(entry.day)??[]),entry])
  return [...days.keys()].sort((a,b)=>b.localeCompare(a)).map(day=>`<section class="history-day">
    <div class="between history-day-title"><strong>${dateLabel(day)}</strong><small>${transactionTotals(days.get(day)!)}</small></div>
    ${rows(book,days.get(day)!)}</section>`).join('')
}
function periodLabel(book:Book,period:string,cycleDay:number){
  if(period.length===7)return monthName(period)
  const {start,end}=budgetPeriodRange(book,period,cycleDay)
  const format=(day:string)=>new Date(day+'T12:00:00').toLocaleDateString(locale(),{day:'numeric',month:'short',year:'numeric'})
  return `${format(start)} - ${format(end)}`
}
function ticket(n:number,text='Saldo total'){
  const amount=rupiah(n)
  const width=Math.min(545,Math.max(135,amount.length*47))
  return `<section class="ticket"><div class="between"><h1>${text}</h1><i aria-hidden="true"></i></div>
    <svg viewBox="170 0 550 124" role="img" aria-label="${amount}"><text x="170" y="103" text-anchor="start" textLength="${width}" lengthAdjust="spacingAndGlyphs"><tspan font-size="60">${n<0?'&minus;':''}Rp </tspan>${Math.abs(n).toLocaleString('id-ID')}</text></svg></section>`
}
export type Filters={wallet:string;kind:string;category:string;query:string;from:string;until:string}
export const clearFilters=():Filters=>({wallet:'',kind:'',category:'',query:'',from:'',until:''})
export function filtered(book:Book,f:Filters){
  return active(book).filter(e=>(!f.wallet||e.wallet===f.wallet||e.to===f.wallet)&&(!f.kind||e.kind===f.kind)
    &&(!f.category||e.category===f.category)&&(!f.from||e.day>=f.from)&&(!f.until||e.day<=f.until)
    &&e.note.toLowerCase().includes(f.query.toLowerCase()))
}
export function filterForm(b:Book,f:Filters){
  return `<form data-form="filters"><label>Cari catatan<input name="query" value="${esc(f.query)}"></label>
    <label>Dompet<select name="wallet">${option('','Semua dompet')}${b.wallets.map(w=>option(w.id,w.name,f.wallet)).join('')}</select></label>
    <label>Jenis<select name="kind">${option('','Semua jenis')}${(['in','out','move'] as const).map(k=>option(k,label(k),f.kind)).join('')}</select></label>
    <label>Kategori<select name="category">${option('','Semua kategori')}${b.categories.map(c=>option(c.id,c.name+' / '+label(c.kind),f.category)).join('')}</select></label>
    <div class="pair"><label>Dari<input type="date" name="from" value="${esc(f.from)}"></label><label>Sampai<input type="date" name="until" value="${esc(f.until)}"></label></div>
    <button class="primary">Terapkan</button>${btn('clear','Hapus filter')}</form>`
}
function walletView(b:Book){
  const amounts=balances(b)
  return ticket(sum(amounts.values()),'Saldo semua dompet')+`<div class="actions">${addButton('walletForm','Tambah dompet')}${btn('move',icon('ArrowLeftRight')+'Transfer')}</div>`+
    b.wallets.map(w=>btn('walletForm',`<span class="badge">${icon('Wallet')}</span><span><strong>${esc(w.name)}</strong><small>${tr(walletTypes[w.type])}${w.archived?' &middot; '+tr('Diarsipkan'):''}</small><small>${tr('Awal')} ${rupiah(w.opening)}</small></span><b>${rupiah(amounts.get(w.id)!)}</b>`,w.id,'entry')).join('')
}
function categoryView(b:Book){
  return `<div class="between title"><h1>Kategori</h1>${addButton('categoryForm','Tambah kategori')}</div>`+
    (['out','in'] as const).map(kind=>`<h2 class="section">${label(kind)}</h2>`+b.categories.filter(c=>c.kind===kind).map(c=>
      btn('categoryForm',`${badge(c)}<span>${esc(c.name)}${c.archived?'<small>Diarsipkan</small>':''}</span>${icon('Pencil')}`,c.id,'entry')).join('')).join('')
}
function budgetList(b:Book,month:string,short=false,cycleDay=1){
  const budgets=progress(b,month)
  if(!budgets.length)return `<p class="empty">${month.length===7?tr('Belum ada anggaran bulan ini.'):tr('Belum ada anggaran periode ini.')}</p>`
  const days=budgetDaysRemaining(b,month,today(),cycleDay)
  return budgets.slice(0,short?3:undefined).map(x=>{
    const c=b.categories.find(y=>y.id===x.category)!
    const pct=x.percent>100 && x.percent<100.1?'&gt;100':x.percent<100&&x.percent>99.9?'&lt;100':x.percent.toLocaleString('id-ID',{maximumFractionDigits:1})
    return `<section class="limit"><div class="between"><strong>${esc(c.name)}${c.archived?' ('+tr('arsip')+')':''}</strong><span class="${x.remaining<0?'warn':''}">${pct}% &middot; ${tr(x.status)}</span></div>
      <div class="meter" aria-hidden="true"><i style="width:${Math.min(100,x.percent)}%;background:${x.remaining<0?'#ffa695':colors.includes(c.color)?c.color:colors[0]}"></i></div>
      <div class="between"><small>${rupiah(x.spent)} / ${rupiah(x.limit)}</small><small>${tr('Sisa')} ${rupiah(x.remaining)} &middot; ${tr('untuk')} ${days} ${tr('hari')}</small></div>
      ${short?'':btn('budgetForm',icon('Pencil')+'Ubah batas',x.id,'plain')}</section>`
  }).join('')
}
function insights(b:Book,month:string){
  const weeks=Array.from({length:5},()=>({in:0,out:0}))
  for(const e of b.entries)if(!e.voided&&e.kind!=='move'&&e.day.startsWith(month+'-'))weeks[Math.floor((Number(e.day.slice(-2))-1)/7)][e.kind]+=e.amount
  const max=Math.max(...weeks.flatMap(w=>[w.in,w.out]))
  const amounts=spending(b,month),total=sum(amounts.values())
  const parts=b.categories.filter(c=>amounts.has(c.id)).map(c=>({c,n:amounts.get(c.id)!})).sort((a,b)=>b.n-a.n)
  const bars=weeks.map((w,i)=>{
    const description=`${tr('Minggu')} ${i+1}: ${label('in')} ${rupiah(w.in)}, ${label('out')} ${rupiah(w.out)}`
    return `<div role="img" aria-label="${description}" title="${description}"><div class="bars"><i style="height:${w.in/max*100}%"></i><i style="height:${w.out/max*100}%"></i></div><small>${locale()==='en'?'W':'M'}${i+1}</small></div>`
  }).join('')
  const chart=max?`<div class="legend"><span>Masuk</span><span>Keluar</span></div><div class="weeks">${bars}</div>`:'<p class="empty">Belum ada arus kas bulan ini.</p>'
  const strip=total?`<div class="strip" aria-hidden="true">${parts.map(({c,n})=>`<i style="background:${c.color};width:${100*n/total}%"></i>`).join('')}</div>`+
    parts.map(({c,n})=>`<div class="split"><span>${badge(c)}${esc(c.name)}</span><b>${rupiah(n)}</b></div>`).join(''):'<p class="empty">Belum ada pengeluaran.</p>'
  return `<div class="reports"><section><h2>Arus kas mingguan</h2>${chart}</section><section><h2>Rincian pengeluaran</h2>${strip}</section></div>`
}
export function view(b:Book,page:string,month:string,filters:Filters,budgetPeriod=month,cycleDay=1){
  if(page==='wallet')return walletView(b)
  if(page==='categories')return categoryView(b)
  if(page==='history'){
    const matches=filtered(b,filters)
    return `<div class="between title"><h1>Riwayat</h1>${btn('filters',icon('List')+'Cari &amp; filter')}</div>`+
      `<div class="history-total"><strong>${tr('Total hasil')}</strong><span>${transactionTotals(matches)||tr('Belum ada transaksi.')}</span></div>`+
      btn('files',icon('FileSpreadsheet')+'Impor / ekspor','','plain')+(Object.values(filters).some(Boolean)?btn('clear','Hapus filter '+icon('X'),'','plain'):'')+historyRows(b,matches)
  }
  const picker=`<div class="period"><button title="Bulan sebelumnya" aria-label="Bulan sebelumnya" data-go="prev">${icon('ArrowRight')}</button>
    <button data-go="month">${monthName(month)} ${icon('CalendarDays')}</button><button title="Bulan berikutnya" aria-label="Bulan berikutnya" data-go="next">${icon('ArrowRight')}</button></div>`
  if(page==='budget'){
    const lines=progress(b,budgetPeriod),days=budgetDaysRemaining(b,budgetPeriod,today(),cycleDay)
    const budgetPicker=budgetPeriod.length===7?
      `<div class="period"><button title="Bulan sebelumnya" aria-label="Bulan sebelumnya" data-go="prev">${icon('ArrowRight')}</button>
      <button data-go="month">${periodLabel(b,budgetPeriod,cycleDay)} ${icon('CalendarDays')}</button><button title="Bulan berikutnya" aria-label="Bulan berikutnya" data-go="next">${icon('ArrowRight')}</button></div>`:
      `<div class="period"><button title="Periode sebelumnya" aria-label="Periode sebelumnya" data-go="prev">${icon('ArrowRight')}</button>
      <button data-go="cycleSetup">${periodLabel(b,budgetPeriod,cycleDay)} ${icon('CalendarDays')}</button><button title="Periode berikutnya" aria-label="Periode berikutnya" data-go="next">${icon('ArrowRight')}</button></div>`
    const cycleAction=budgetPeriod.length===7?btn('cycleSetup','Atur tanggal siklus','','plain'):btn('calendarBudget','Bulan kalender','','plain')
    const remaining=sum(lines.map(x=>x.remaining))
    return ticket(sum(lines.map(x=>x.limit)),budgetPeriod.length===7?'Batas anggaran bulanan':'Batas anggaran periode')+budgetPicker+cycleAction+
      `<div class="budget-summary"><strong>${tr('Sisa anggaran')} ${rupiah(remaining)}</strong><span>${tr('untuk')} ${days} ${tr('hari')}</span></div>`+
      `<div class="between title"><h2>Batas per kategori</h2>${addButton('budgetForm','Tambah anggaran')}</div>`+budgetList(b,budgetPeriod,false,cycleDay)
  }
  const summary=totals(b,month)
  const stats=`<div class="stats">${(['in','out'] as const).map(k=>`<div>${icon(k==='in'?'ArrowDownLeft':'ArrowUpRight')}<div><small>${k==='in'?'Masuk':'Keluar'}</small><b>${rupiah(summary[k])}</b></div></div>`).join('')}</div>`
  if(page==='report'){
    return '<h1>Laporan</h1>'+picker+stats+line('Arus kas',rupiah(summary.in-summary.out))+insights(b,month)
  }
  const count=dueItems(b).length
  const due=count?btn('repeat',`${icon('Repeat2')}${tr('Tinjau jatuh tempo')} (${count}${count===50?'+':''})${icon('ArrowRight')}`,'','due'):''
  return ticket(summary.balance)+picker+stats+due+title('Transaksi terakhir','history','Lihat semua')+rows(b,active(b).slice(0,4))+insights(b,month)+
    title('Anggaran','budget','Kelola')+budgetList(b,budgetPeriod,true,cycleDay)+title('Arus kas','report','Laporan')+line(monthName(month),rupiah(summary.in-summary.out))
}
