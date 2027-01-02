import {empty,save,undo,active,rupiah,makeEntry,parseAmount,reconcile,today,balances,budgetCycleDay,currentBudgetPeriod,shiftBudgetPeriod,putCategory,putBudget,putWallet,removeEntry,glyphs,colors,walletTypes,type Book,type Entry,type Snapshot,type Remote,type Wallet,type Kind,type Category,type Flow} from './ledger.ts'
import {snapshotOf} from './files.ts'
import {repeatView,workflows} from './workflows.ts'
import {translateUI,tr,setLocale} from './locale.ts'
import {esc,icon,btn,label,option,monthName,dateLabel,walletName,walletPath,categoryName,tabs,view,clearFilters,filterForm,displayBook} from './views.ts'
import {livingHome,monthStory,walletStack} from './club.ts'
import {capture} from './capture.ts'
import {arrive,countBalance,deliver,expandRow,gestures} from './motion.ts'
import type {CaptureInput,CaptureResult} from '../supabase/functions/magic-capture/vocabulary.ts'
import {change} from './store.ts'
import {newQuickRequest,quickChange,type QuickResult} from './quick.ts'
import {quickForm,quickFeedback,quickLocked,resizeComposer,type PanelState} from './quickPanel.ts'
import type {QuickRequest} from './language.ts'

export type Cloud={key:string; email:string; captureDraft?:(input:CaptureInput)=>Promise<CaptureResult>;sync:(current:Book,replacement?:Snapshot)=>Promise<Remote>; logout:()=>Promise<void>}
const brand='<div class="brand"><img src="/logo.svg" alt="">Fynmate</div>'
const art='<img class="art" src="/receipt.svg" alt="">'
const close='<button type="button" data-go="close" aria-label="Tutup">'+icon('X')+'</button>'

const amountField=(title='Nominal',value?:number)=>`<label>${title} (Rp)<input inputmode="numeric" name="raw" value="${value??''}" placeholder="${title==='Saldo awal'?'0':'25.000'}" maxlength="20" ${title==='Saldo awal'?'':'required'}></label>`
const nameField=(title:string,text:string)=>`<label>Nama ${title}<input name="name" maxlength="48" value="${esc(text)}" required></label>`
const archiveBtn=(go:string,row:{id:string,archived:boolean})=>btn(go,row.archived?'Aktifkan kembali':'Arsipkan',row.id)
const monthField=(month:string)=>`<label>Bulan<input type="month" name="period" value="${month}" required pattern="[0-9]{4}-[0-9]{2}"></label>`
function walletForm(w?:Wallet,first=false){
  return `<form data-form="wallet" data-id="${esc(w?.id??'')}">${nameField('dompet',w?.name??(first?'Dompet Utama':''))}
    <label>Jenis<select name="type">${Object.entries(walletTypes).map(([id,name])=>option(id,tr(name),w?.type)).join('')}</select></label>
    ${amountField('Saldo awal',w?.opening)}<small>Saldo awal bukan pemasukan.</small>
    <button class="primary">${w?'Simpan perubahan':'Buat dompet'} ${icon('ArrowRight')}</button>
    ${w?archiveBtn('archiveWallet',w):''}</form>`
}
function categoryForm(c?:Category){
  const swatches=['Limau','Ungu','Merah muda','Biru','Kuning','Hijau']
  return `<form data-form="category" data-id="${esc(c?.id??'')}">${nameField('kategori',c?.name??'')}
    ${c?`<p>${label(c.kind)}</p>`:'<label>Jenis<select name="kind"><option value="out">Uang keluar</option><option value="in">Uang masuk</option></select></label>'}
    <fieldset><legend>Ikon</legend>${Object.entries(glyphs).map(([key,name])=>`<label title="${name}"><input type="radio" name="glyph" value="${key}" aria-label="${name}" ${key===(c?.glyph??'Tag')?'checked':''}><span>${icon(key as keyof typeof glyphs)}</span></label>`).join('')}</fieldset>
    <fieldset><legend>Warna</legend>${colors.map((color,i)=>`<label title="${swatches[i]}"><input type="radio" name="color" value="${color}" aria-label="${swatches[i]}" ${color===(c?.color??colors[0])?'checked':''}><span style="background:${color}">${icon('Check')}</span></label>`).join('')}</fieldset>
    <button class="primary">Simpan kategori</button>${c?archiveBtn('archiveCategory',c):''}</form>`
}

export function mount(root:HTMLElement,cloud:Cloud|null,sample=false,seed?:(book:Book)=>Book){
  const key=cloud?.key??(seed?'receipt-club-preview-2':sample?'sandbox-catat-2027':'sandbox-v1')
  const journal='fynmate:quick:'+key
  let request:QuickRequest|null=null,panel:PanelState=null,hideBalance=false
  let book=empty(), page='home', month=today().slice(0,7), budgetPeriod=month, cycleDay=1, status='', failure='', busy=false, alive=true, loaded=false
  let draft:Entry|null=null, editing:Kind='out', syncing=false, again=false
  let original:Entry|undefined,filters=clearFilters()
  const preference='fynmate:category-language:'+key
  let language:'id'|'en'='id'
  let dark=false,restoring=false
  try {if((window.localStorage.getItem(preference)??window.localStorage.getItem('fynmate:language'))==='en')language='en'} catch { /* Session only */ }
  try {dark=(window.localStorage.getItem('theme:'+key)??window.localStorage.getItem('fynmate:theme'))==='dark'}catch { /* Session only */ }
  function appearance(){
    setLocale(language)
    if(document.documentElement){document.documentElement.lang=language;document.documentElement.classList.toggle('dark',dark)}
  }
  appearance()
  const display=()=>displayBook(book,language)
  root.innerHTML='<div class="screen"></div><dialog></dialog>'
  const screen=root.querySelector<HTMLElement>('.screen')!
  const dialog=root.querySelector('dialog')!
  const magic=capture(screen,()=>book,display,cloud?.captureDraft)
  const offsets=new Map<string,number>()
  let slide=0,story=0,selected='',inline=false,previousPage='',previousCatalog='',previousContent=''
  function issue(text:string){
    const target=(dialog.open?dialog:screen).querySelector('[role="alert"]')
    if(target) target.textContent=tr(text)
  }
  function render(){
    if(!alive) return
    const state=!cloud?tr('Demo lokal'):book.pending.length?`${book.pending.length} ${tr('belum tersinkron')}`:tr(status)
    const intro=cloud?'Data tersimpan di Supabase. Masuk dengan akun Google yang sama untuk membuka kembali catatanmu.':'Demo lokal tanpa cloud. Gunakan data contoh.'
    if(!book.wallets.length){
      if(dialog.open) dialog.close()
      screen.innerHTML=translateUI(`<main class="welcome">${brand}${art}<h1>${loaded?'Dompet pertama':'Buka dompet'}</h1><p>${intro}</p>
        ${loaded?walletForm(undefined,true)+`<label>Bahasa<select name="categoryLanguage">${option('id','Bahasa Indonesia',language)}${option('en','English',language)}</select></label>`:
        `<p role="status">${status}</p>${failure?'<button data-go="sync">Coba lagi</button>':''}`}
        <p role="alert">${failure}</p>${cloud?'<button class="plain" data-go="logout">Keluar dari akun</button>':''}</main>`)
      return
    }
    const newest=book.entries.find(e=>!e.voided&&e.id===book.undo)
    const content=page==='home'?livingHome(display(),month,budgetPeriod,cycleDay,hideBalance,slide,selected):page==='repeat'?repeatView(display()):view(display(),page,month,filters,budgetPeriod,cycleDay,hideBalance)
    const markup=translateUI(`<header>${brand}<span class="mast">/ &nbsp; PERSONAL FINANCE</span><div class="tools"><div class="status" role="status">${state}${cloud && !navigator.onLine?' · '+tr('Luring'):''}</div><button data-go="repeat" aria-label="Transaksi rutin" title="Transaksi rutin">${icon('Repeat2')}</button><button data-go="settings" aria-label="Pengaturan" title="Pengaturan">${icon('Settings')}</button></div></header>
      <main><div role="alert">${failure}</div>${content}</main>
      ${newest?`<div class="toast" role="status"><span>${rupiah(newest.amount)} ${tr('tersimpan')}<small>${dateLabel(newest.day)}</small></span><button data-go="undo" data-id="${esc(newest.id)}">Batalkan</button><button data-go="dismiss" aria-label="Tutup pesan">${icon('X')}</button></div>`:''}
      <nav><div class="railbrand">${brand}</div><small class="railcap">WORKSPACE</small>${tabs.map(([id,name,symbol])=>`<button data-go="${id}" ${page===id?'aria-current="page"':''}>${icon(symbol)}${name}</button>`).join('')}<button aria-label="Catat transaksi" title="Catat transaksi" class="add" data-go="add">${icon('Plus')}<span>Catat transaksi</span></button><div class="railend"><i></i> Fynmate Studio <b>02</b></div></nav>`)
    const catalog=JSON.stringify([language,book.wallets.map(w=>[w.id,w.name,w.archived]),book.categories])
    const keep=previousPage===page&&screen.querySelector?.('nav')
    if(keep){
      // Keep the composer and active controls attached, even when a sync finishes mid-edit.
      const oldBalance=screen.querySelector<HTMLElement>('#livemoney')?.dataset.balance
      const next=document.createElement('template');next.innerHTML=markup
      const swap=(selector:string)=>{
        const before=screen.querySelector(selector),after=next.content.querySelector(selector)
        if(!before&&after)screen.append(after)
        else if(before&&!after)before.remove()
        else if(before&&after&&!before.isEqualNode(after))before.replaceWith(after)
      }
      swap('header');swap('nav');swap('.toast')
      if(page==='home'){
        swap('main>[role=alert]')
        for(const selector of ['.salute','.stub','.cash','.activity','.walletstage','.minibudget','.storylink'])swap(selector)
        const nextBalance=next.content.querySelector<HTMLElement>('#livemoney')?.dataset.balance
        if(nextBalance!==oldBalance||previousCatalog!==catalog)swap('.ticketbody')
        countBalance(oldBalance,screen.querySelector('#livemoney'))
        const due=next.content.querySelector('.companion>.due'),old=screen.querySelector('.companion>.due')
        if(due)screen.querySelector('.storylink')?.before(due)
        old?.remove()
        if(catalog!==previousCatalog){swap('.capture2');magic.paint()}
      }else if(previousContent!==content||catalog!==previousCatalog)swap('main')
      else swap('main>[role=alert]')
    }else{
      screen.innerHTML=markup
      if(page==='home')magic.paint()
    }
    previousPage=page;previousContent=content;previousCatalog=catalog
    if(!inline&&panel?.state==='saved'&&dialog.open)updateQuick()
  }
  async function sync(){
    if(!cloud || !alive || restoring) return
    if(syncing){again=true;return}
    syncing=true
    try {
      const run=async()=>{
        if(!alive) return
        const current=await change(key)
        const remote=await cloud.sync(current)
        if(!alive) return
        const next=await change(key,b=>{
          if((b.revision??-1)>(remote.revision??-1))return b
          return reconcile(b,remote,current.pending)
        })
        if(next.epoch!==book.epoch&&book.epoch){dialog.close();flows.clear();magic.reset();inline=false;request=null;panel=null;previousPage='';page='home';filters=clearFilters()}
        const changed=JSON.stringify(book)!==JSON.stringify(next) || status!=='Tersinkron' || !!failure || !loaded
        book=next;loaded=true;status='Tersinkron';failure=''
        if(changed) render()
      }
      if(navigator.locks) await navigator.locks.request('fynmate:'+key,run)
      else await run()
    } catch(error) {
      status='Belum terhubung'
      failure=book.pending.length?'Data belum tersinkron. Jangan hapus data browser.':'Tidak dapat menyinkronkan. Periksa koneksi dan coba lagi.'
      if(error instanceof Error && error.message==='MIGRATION_REQUIRED')failure='Jalankan migrasi Supabase 003 terlebih dahulu. Data lokal tetap tersimpan.'
      if(error instanceof Error && error.message==='RESTORE_CONFLICT')failure='Buku cloud diganti. Unduh cadangan lokal sebelum melanjutkan.'
      if(!loaded || book.wallets.length) render()
      else issue(failure)
    } finally {
      syncing=false
      if(again){again=false;void sync()}
    }
  }
  async function start(){
    try {
      book=await change(key,b=>!cloud&&sample&&!b.wallets.length?(seed??(x=>x))({...b,wallets:[
        {id:'main',name:'BCA',type:'bank',opening:2500000,archived:false},
        {id:crypto.randomUUID(),name:'Jago',type:'bank',opening:1000000,archived:false},
        {id:crypto.randomUUID(),name:'Tunai',type:'cash',opening:250000,archived:false}
      ]}):b)
      cycleDay=budgetCycleDay(book)
      budgetPeriod=book.budgets.some(x=>x.month.length===10)?currentBudgetPeriod(today(),cycleDay):month
      loaded=!cloud || !!book.wallets.length
      status='Menghubungkan...';render();void sync()
      if(book.wallets.length) {
        try {
          const saved=JSON.parse(window.localStorage.getItem(journal)??'null')
          if(saved?.epoch===(book.epoch??'initial')&&typeof saved.text==='string'&&typeof saved.id==='string'){
            request=saved;panel={state:'unknown',title:'Status simpan belum diketahui.'}
            if(saved.review&&['amount','walletId','date','category'].every(k=>typeof saved.review[k]==='string')){
              inline=true;magic.recover(saved,panel)
            }else openQuick()
          }
        } catch { /* Corrupt recovery data is never automatically submitted. */ }
      }
    } catch {failure='Penyimpanan browser tidak tersedia. Izinkan data situs lalu muat ulang.';render()}
  }
  function show(title:string,body:string){
    if(!alive)return
    dialog.className=title==='Catat transaksi'?'record-sheet':''
    dialog.innerHTML=translateUI(`<div class="between"><h2 id="dialogtitle">${title}</h2>${close}</div>${body}<p role="alert"></p>`)
    dialog.scrollTop=0
    dialog.setAttribute('aria-labelledby','dialogtitle')
    if(!dialog.open) dialog.showModal()
    dialog.querySelector<HTMLElement>(dialog.className==='record-sheet'?'[data-go=close]':'input:not([type=hidden]), select, .primary, .purple')?.focus({preventScroll:true})
  }
  function updateQuick(){
    if(inline){magic.status(panel);return}
    const field=dialog.querySelector<HTMLTextAreaElement>('#sentence')
    if(!field)return
    const locked=quickLocked(panel)
    field.readOnly=locked
    dialog.querySelector<HTMLButtonElement>('.quick-save')!.disabled=locked||!field.value.trim()||panel?.state==='wallet'||panel?.state==='category'
    dialog.querySelectorAll<HTMLButtonElement>('.manual-actions button').forEach(b=>b.disabled=locked)
    const {message,choices}=quickFeedback(display(),panel)
    const status=dialog.querySelector<HTMLElement>('#quick-status')!
    if(status.innerHTML!==message)status.innerHTML=message
    dialog.querySelector<HTMLElement>('.quick-options')!.innerHTML=choices
    dialog.querySelector<HTMLElement>('.response')!.scrollTop=0
    resizeComposer(dialog)
  }
  function openQuick(){
    if(inline&&quickLocked(panel)){navigate('home');magic.expand();return}
    inline=false
    if(!quickLocked(panel)){panel=null;request=null}
    show('Catat transaksi',quickForm(request,panel));updateQuick()
  }
  function forgetRequest(id:string){
    try{
      if(JSON.parse(window.localStorage.getItem(journal)??'null')?.id===id)window.localStorage.removeItem(journal)
    }catch{ /* Recovery checks the original ID before attempting a write. */ }
  }
  async function submitQuick(checkOnly=false){
    if(!request || panel?.state==='sending')return
    const current=request
    const from=inline?screen.querySelector('.smartpaper')?.getBoundingClientRect():undefined
    panel={state:'sending',title:checkOnly?'Memeriksa status…':'Menyimpan transaksi…'}
    updateQuick()
    if(!checkOnly){
      try{window.localStorage.setItem(journal,JSON.stringify(current))}
      catch{panel={state:'correct',title:'Gagal menyimpan. Periksa ruang penyimpanan.'};updateQuick();return}
    }
    let result:QuickResult|undefined
    try{
      if(checkOnly){
        book=await change(key)
        result=quickChange(book,current,true).result
      }else{
        book=await change(key,b=>{
          const next=quickChange(b,current)
          result=next.result
          return cloud?next.book:{...next.book,pending:[]}
        })
      }
      if(!result)throw Error('Missing outcome')
    }catch{
      panel={state:'unknown',title:'Status simpan belum diketahui.'}
      if(alive)updateQuick()
      return
    }
    if(result.state!=='failed')forgetRequest(current.id)
    if(!alive)return
    panel=result
    if(result.state==='saved'){
      request=null
      const field=dialog.querySelector<HTMLTextAreaElement>('#sentence')
      if(field)field.value=''
      render();void sync()
    }
    updateQuick()
    if(inline&&result.state==='saved'){
      magic.collapse();deliver(screen,from,result.entry)
      if(window.matchMedia?.('(min-width:741px)').matches)magic.field()?.focus({preventScroll:true})
      else screen.querySelector<HTMLElement>('[data-go=undo]')?.focus({preventScroll:true})
    }
  }
  async function persist(edit:(b:Book)=>Book){
    book=await change(key,b=>{
      if(b.epoch!==book.epoch)throw Error('Data berubah. Muat ulang.')
      const next=edit(b)
      return cloud?next:{...next,pending:[]}
    })
    failure='';if(dialog.open)dialog.close();render();void sync()
  }
  async function guard(action:()=>Promise<void>){
    if(busy || !alive)return
    busy=true
    try {await action()} catch(e){issue(e instanceof Error && !(e instanceof DOMException)?e.message:'Gagal menyimpan. Periksa ruang penyimpanan.')}
    finally{busy=false}
  }
  function navigate(target:string){
    if(dialog.open)dialog.close()
    const changed=page!==target
    offsets.set(page,window.scrollY||0)
    page=target;render();window.scrollTo(0,offsets.get(target)??0)
    if(changed){
      // Never transform a parent of the fixed mobile input.
      arrive(screen.querySelector?.(page==='home'?'.salute':'main'))
      const heading=screen.querySelector?.<HTMLElement>('h1')
      if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true})}
    }
  }
  async function restore(candidate:Book,prior:Book){
    if(syncing||prior.pending.length||cloud&&(!navigator.onLine||prior.revision===undefined))throw Error('Sinkronkan sebelum memulihkan.')
    const unchanged=(current:Book)=>{
      if(JSON.stringify(current)!==JSON.stringify(prior))throw Error('Data berubah. Muat ulang.')
    }
    restoring=true
    try {
      const run=async()=>{
        unchanged(await change(key))
        const restored=cloud?await cloud.sync(prior,snapshotOf(candidate)):{...candidate,epoch:crypto.randomUUID()}
        book=await change(key,current=>{unchanged(current);return {...empty(),...restored,undo:null,pending:[]}})
      }
      if(navigator.locks)await navigator.locks.request('fynmate:'+key,run)
      else await run()
      filters=clearFilters();month=today().slice(0,7);cycleDay=budgetCycleDay(book)
      budgetPeriod=book.budgets.some(x=>x.month.length===10)?currentBudgetPeriod(today(),cycleDay):month
      failure='';flows.clear();magic.reset();inline=false;panel=null;request=null;previousPage='';navigate('home')
    }catch{throw Error('Periksa sinkronisasi dan tinjau kembali sebelum memulihkan.')}
    finally{restoring=false}
  }
  const flows=workflows({raw:()=>book,display,filters:()=>filters,show,navigate,persist,restore,cloud:!!cloud})
  const destinations=(source:string)=>book.wallets.filter(w=>w.id!==source&&(!w.archived||w.id===original?.to))
  const walletOptions=(list:Wallet[],selected?:string)=>list.map(w=>option(w.id,w.name+(w.archived?' (arsip)':''),selected)).join('')
  function entryForm(kind:Kind,e?:Entry){
    editing=kind
    const wallets=book.wallets.filter(w=>(!w.archived||w.id===original?.wallet)&&(kind!=='move'||destinations(w.id).length))
    if(!wallets.length){
      show(label(kind),'<p>Transfer memerlukan dua dompet aktif.</p>'+btn('walletForm','Tambah dompet','','primary'));return
    }
    const source=wallets.find(w=>w.id===e?.wallet)??wallets[0]
    const choices=display().categories.filter(c=>c.kind===kind&&(!c.archived||c.id===original?.category))
    if(kind!=='move'&&!choices.length){
      show('Kategori','<p>Belum ada kategori aktif.</p>'+btn('categories','Kelola kategori','','primary'));return
    }
    const other=kind==='move'?`<label>Ke dompet<select name="to">${walletOptions(destinations(source.id),e?.to)}</select></label>`:
      `<label>Kategori<select name="category">${choices.map(c=>option(c.id,c.name,e?.category)).join('')}</select></label>`
    show(label(kind),`<form data-form="entry">${amountField('Nominal',e?.amount)}
      <label>${kind==='move'?'Dari dompet':'Dompet'}<select name="wallet">${walletOptions(wallets,source.id)}</select></label>${other}
      <label>Tanggal<input type="date" name="day" max="${today()}" value="${e?.day??today()}" required></label>
      <label>Catatan (opsional)<input name="note" maxlength="120" value="${esc(e?.note??'')}" placeholder="${kind==='out'?'Kopi susu':kind==='move'?'Isi saldo':'Proyek ilustrasi'}"></label>
      <button class="primary">Periksa kembali ${icon('ArrowRight')}</button></form>`)
  }
  function detail(e:Entry){
    return `<h3>${label(e.kind)} &middot; ${rupiah(e.amount)}</h3><p>${walletPath(book,e)}</p>
      <p>${categoryName(display(),e)} &middot; ${esc(e.day)}</p>${e.note?`<p>${esc(e.note)}</p>`:''}`
  }
  function budgetForm(id:string){
    const old=book.budgets.find(x=>x.id===id&&!x.removed)
    const items=display().categories.filter(c=>c.kind==='out'&&(!c.archived||c.id===old?.category))
    if(!items.length){show('Anggaran',btn('categories','Kelola kategori'));return}
    const period=old?.month??(page==='budget'?budgetPeriod:month)
    const used=new Set(book.budgets.filter(x=>!x.removed&&x.month===period).map(x=>x.category))
    const category=old?.category??items.find(c=>!used.has(c.id))?.id
    show(old?'Ubah batas':'Tambah anggaran',`<form data-form="budget" data-id="${esc(id)}">
      ${old?`<p>${old.month} &middot; ${esc(items.find(c=>c.id===category)!.name)}</p>`:
        (period.length===7?monthField(period):`<p>${period} - ${esc(items.find(c=>c.id===category)!.name)}</p>`)+`<input type="hidden" name="period" value="${esc(period)}"><label>Kategori<select name="category">${items.map(c=>option(c.id,c.name,category)).join('')}</select></label>`}
      ${amountField(period.length===7?'Batas bulanan':'Batas periode',old?.limit)}<button class="primary">Simpan batas</button>
      ${old?btn('removeBudget','Hapus batas',old.id):''}</form>`)
  }
  function submit(event:Event){
    event.preventDefault()
    const target=event.target as HTMLFormElement
    const data=new FormData(target), val=(k:string)=>String(data.get(k)??'').trim()
    const id=target.dataset.id??''
    void guard(async()=>{
      switch(target.dataset.form){
        case 'quick':{
          if(!val('sentence')||quickLocked(panel)||panel?.state==='wallet'||panel?.state==='category')return
          request=newQuickRequest(book,String(data.get('sentence')))
          await submitQuick();return
        }
        case 'wallet':{
          const old=book.wallets.find(w=>w.id===id)
          const w:Wallet={id:id||(book.wallets.length?crypto.randomUUID():'main'),name:val('name'),
            opening:parseAmount(val('raw')||'0',true),type:(val('type')||'cash') as Wallet['type'],archived:old?.archived??false}
          await persist(b=>putWallet(b,w));return
        }
        case 'category':{
          const old=book.categories.find(c=>c.id===id)
          const name=old&&val('name')===display().categories.find(c=>c.id===id)?.name?old.name:val('name')
          const c:Category={id:id||crypto.randomUUID(),kind:old?.kind??val('kind') as Flow,name,
            color:val('color'),glyph:val('glyph') as Category['glyph'],archived:old?.archived??false}
          await persist(b=>putCategory(b,c));return
        }
        case 'budget':{
          const old=book.budgets.find(x=>x.id===id)
          const period=old?.month??val('period')??budgetPeriod,category=old?.category??val('category')
          await persist(b=>putBudget(b,period,category,parseAmount(val('raw')),id?'edit':'new',period.length===10?cycleDay:undefined))
          if(period.length===7)month=period
          budgetPeriod=period;render();return
        }
        case 'month':{
          if(!/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(val('period')))throw Error('Gunakan format YYYY-MM.')
          month=val('period');budgetPeriod=month;dialog.close();render();return
        }
        case 'cycle':{
          const period=val('periodStart')
          if(!/^(?!0000)\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(period)||today(new Date(period+'T12:00:00'))!==period)throw Error('Pilih tanggal mulai siklus yang valid.')
          cycleDay=Number(period.slice(-2));budgetPeriod=period;dialog.close();render();return
        }
        case 'filters':{
          if(val('from')&&val('until')&&val('from')>val('until'))throw Error('Periksa rentang tanggal.')
          filters={query:val('query'),wallet:val('wallet'),category:val('category'),kind:val('kind'),from:val('from'),until:val('until')}
          navigate('history');return
        }
        case 'entry':{
          const row=makeEntry(book,editing,val('raw'),val('day'),val('category'),val('note'),val('wallet'),val('to'),original)
          const after=balances(save(book,row,original))
          const involved=new Set([row.wallet,row.to,original?.wallet,original?.to])
          const lines=[...involved].filter((w):w is string=>!!w).map(w=>`<div class="line">${walletName(book,w)}<b>${rupiah(after.get(w)!)}</b></div>`)
          const negative=[...after].some(([w,n])=>involved.has(w)&&n<0)
          draft=row
          show('Periksa kembali',detail(row)+'<strong>Saldo setelahnya</strong>'+lines.join('')+
            (negative?'<p class="warn">Saldo dompet akan negatif.</p>':'')+
            (editing==='move'?'<small>Transfer tidak mengubah saldo total atau anggaran.</small>':'')+
            btn('save','Simpan transaksi '+icon('Check'),'','primary')+btn('back','Kembali'));return
        }
        default:await flows.submit(target.dataset.form??'',id,data)
      }
    })
  }
  function click(event:Event){
    const el=(event.target as Element).closest<HTMLButtonElement>('[data-go]')
    if(!el)return
    const go=el.dataset.go!,id=el.dataset.id??''
    void guard(async()=>{
      if(tabs.some(t=>t[0]===go)||go==='categories'||go==='report'){navigate(go);return}
      switch(go){
        case 'assist':void magic.assist();return
        case 'sample':{
          if(quickLocked(panel))return
          const w=book.wallets.find(w=>!w.archived)
          magic.input('kopi 25k'+(w?' via '+w.name:''));magic.field()?.focus({preventScroll:true});return
        }
        case 'discard':if(!quickLocked(panel)){magic.reset();magic.paint();magic.field()?.focus({preventScroll:true})}return
        case 'collapse':magic.collapse();return
        case 'pickWallet':case 'pickCategory':magic.choose(go==='pickWallet',id);return
        case 'commit':{
          if(quickLocked(panel)){openQuick();return}
          const prepared=magic.commit()
          if(!prepared)return
          inline=true;request=prepared;await submitQuick();return
        }
        case 'chart':{
          selected=id
          const plot=screen.querySelector('.plot')
          if(!plot)return
          plot.querySelectorAll<HTMLButtonElement>('.barbtn').forEach(button=>{
            const on=button.dataset.id===selected
            button.setAttribute('aria-pressed',String(on));button.classList.toggle('pick',on)
          })
          const read=plot.querySelector('.chartread')!
          read.innerHTML=`<b>${dateLabel(selected)}</b><span>${tr('Masuk')} ${rupiah(Number(el.dataset.in))}</span><span>${tr('Keluar')} ${rupiah(Number(el.dataset.out))}</span>`;return
        }
        case 'nextw':case 'prevw':{
          const length=book.wallets.filter(w=>!w.archived).length
          if(length<2)return
          slide=(slide+(go==='nextw'?1:-1)+length)%length
          const stage=screen.querySelector('.walletstage')!
          stage.innerHTML=walletStack(display(),slide,hideBalance)
          arrive(stage.querySelector('.bankcard'),go==='nextw'?18:-18,0)
          stage.querySelector<HTMLElement>(`[data-go=${go}]`)?.focus({preventScroll:true});return
        }
        case 'story':case 'storynext':case 'storyback':{
          story=go==='story'?0:story+(go==='storynext'?1:-1)
          if(story<0||story>2){dialog.close();return}
          show('Monthly Stories',monthStory(display(),month,story))
          dialog.querySelector<HTMLElement>('[data-go=storynext]')?.focus({preventScroll:true});return
        }
        case 'close':flows.clear();dialog.close();return
        case 'settings':show('Pengaturan',btn('categories',icon('Tags')+'Kategori')+btn('report',icon('ChartPie')+'Laporan')+
          btn('repeat',icon('Repeat2')+'Transaksi rutin')+btn('files',icon('FileSpreadsheet')+'Impor / ekspor')+
          `<label>Bahasa<select name="categoryLanguage">${option('id','Bahasa Indonesia',language)}${option('en','English',language)}</select></label>`+
          btn('theme',icon(dark?'Sun':'Moon')+(dark?'Mode terang':'Mode gelap'))+
          (cloud?`<p>${esc(cloud.email)}</p><p>${tr(status)} &middot; ${book.pending.length} ${tr('tertunda')}</p><p>Hanya transaksi tersinkron yang dapat dipulihkan setelah data browser dihapus.</p>${btn('sync','Sinkronkan sekarang')}${btn('logout','Keluar dari akun')}`:'<p>Demo lokal. Data hanya tersimpan di browser ini.</p>'));return
        case 'theme':dark=!dark;try{window.localStorage.setItem('theme:'+key,dark?'dark':'light');window.localStorage.setItem('fynmate:theme',dark?'dark':'light')}catch{}appearance();dialog.close();render();return
        case 'logout':
          if(!cloud)return
          if((await change(key)).pending.length) throw Error('Sinkronkan perubahan sebelum keluar.')
          await cloud.logout();await change(key,b=>b.pending.length?b:empty());return
        case 'sync':dialog.close();await sync();return
        case 'month':show('Pilih bulan',`<form data-form="month">${monthField(month)}<button class="primary">Terapkan</button>${btn('now','Bulan ini')}</form>`);return
        case 'cycleSetup':show('Atur tanggal siklus',`<form data-form="cycle"><label>Tanggal mulai siklus<input type="date" name="periodStart" value="${budgetPeriod.length===10?budgetPeriod:currentBudgetPeriod(today(),cycleDay)}" required></label><small>Periode berikutnya tetap dimulai pada tanggal yang sama.</small><button class="primary">Terapkan siklus</button></form>`);return
        case 'calendarBudget':budgetPeriod=month;render();return
        case 'now':month=today().slice(0,7);budgetPeriod=month;dialog.close();render();return
        case 'prev':case 'next':{
          if(page==='budget'){
            if(budgetPeriod.length===10)budgetPeriod=shiftBudgetPeriod(budgetPeriod,go==='next'?1:-1,cycleDay)
            else {const d=new Date(budgetPeriod+'-01T12:00:00');d.setMonth(d.getMonth()+(go==='next'?1:-1));if(d.getFullYear()>=1000&&d.getFullYear()<=9999){month=today(d).slice(0,7);budgetPeriod=month}}
            render();return
          }
          const d=new Date(month+'-01T12:00:00');d.setMonth(d.getMonth()+(go==='next'?1:-1))
          if(d.getFullYear()>=1000&&d.getFullYear()<=9999){month=today(d).slice(0,7);if(budgetPeriod.length===7)budgetPeriod=month}
          render();arrive(screen.querySelector?.('.stub'),go==='next'?12:-12,0);return
        }
        case 'filters':show('Cari &amp; filter',filterForm(display(),filters));return
        case 'clear':filters=clearFilters();navigate('history');return
        case 'walletForm':show(id?'Ubah dompet':'Dompet baru',walletForm(book.wallets.find(w=>w.id===id)));return
        case 'categoryForm':show(id?'Ubah kategori':'Kategori baru',categoryForm(display().categories.find(c=>c.id===id)));return
        case 'archiveWallet':await persist(b=>{const w=b.wallets.find(x=>x.id===id)!;return putWallet(b,{...w,archived:!w.archived})});return
        case 'archiveCategory':await persist(b=>{const c=b.categories.find(x=>x.id===id)!;return putCategory(b,{...c,archived:!c.archived})});return
        case 'budgetForm':budgetForm(id);return
        case 'removeBudget':show('Hapus batas?',`<p>Transaksi tetap tersimpan.</p>${btn('confirmBudget','Ya, hapus batas',id,'primary')}${btn('budgetForm','Kembali',id)}`);return
        case 'confirmBudget':await persist(b=>{const x=b.budgets.find(o=>o.id===id)!;return putBudget(b,x.month,x.category,x.limit,'remove',x.cycleDay)});return
        case 'add':openQuick();return
        case 'toggleBalance':hideBalance=!hideBalance;render();screen.querySelector<HTMLElement>('[data-go=toggleBalance]')?.focus({preventScroll:true});return
        case 'quickCancel':{
          if(panel?.state==='unknown'||panel?.state==='sending')return
          if(request)forgetRequest(request.id)
          request=null;panel=null;if(inline)magic.reset();updateQuick();return
        }
        case 'quickStatus':if(panel?.state==='unknown')await submitQuick(true);return
        case 'quickRetry':if(panel?.state==='failed')await submitQuick();return
        case 'quickWallet':case 'quickCategory':{
          const wallet=go==='quickWallet'
          if(!request||panel?.state!==(wallet?'wallet':'category')||!panel.options.some(o=>o.id===id))return
          request={...request,[wallet?'walletId':'categoryId']:id}
          await submitQuick();return
        }
        case 'in':case 'out':case 'move':original=undefined;draft=null;entryForm(go);return
        case 'detail':case 'edit':case 'delete':case 'duplicate':{
          const row=book.entries.find(e=>e.id===id&&!e.voided)
          if(!row)throw Error('Transaksi tidak ditemukan.')
          if(go==='detail'&&el.classList?.contains('entry')){expandRow(screen,el,row);return}
          if(go==='duplicate'){
            if(!book.wallets.some(w=>!w.archived&&w.id===row.wallet)||row.to&&!book.wallets.some(w=>!w.archived&&w.id===row.to))throw Error('Pilih dompet aktif.')
            if(row.kind!=='move'&&!book.categories.some(c=>c.id===row.category&&!c.archived))throw Error('Pilih kategori yang sesuai.')
            original=undefined;draft=null;entryForm(row.kind,{...row,day:today()});return
          }
          if(go==='detail')show('Detail transaksi',detail(row)+btn('edit',icon('Pencil')+'Ubah',id,'primary')+btn('delete',icon('Trash2')+'Hapus',id))
          if(go==='edit'){original=row;entryForm(row.kind,row)}
          if(go==='delete')show('Hapus transaksi?',detail(row)+btn('confirmDelete','Ya, hapus',id,'primary')+btn('detail','Kembali',id))
          return
        }
        case 'confirmDelete':await persist(b=>removeEntry(b,id));return
        case 'back':if(draft)entryForm(editing,draft);return
        case 'save':{
          if(!draft)return
          const row=draft
          await persist(b=>save(b,row,original))
          month=row.day.slice(0,7);draft=null
          if(!original)navigate('home');else render()
          return
        }
        case 'undo':await persist(b=>undo(b,id));screen.querySelector?.<HTMLElement>('nav [aria-current]')?.focus({preventScroll:true});return
        case 'dismiss':await persist(b=>({...b,undo:b.undo===book.undo?null:b.undo}));return
        default:await flows.click(go,id)
      }
    })
  }
  const stop=new AbortController(), opts={signal:stop.signal}
  let condensed=false
  window.addEventListener('scroll',()=>{
    const next=window.scrollY>72
    if(next!==condensed){condensed=next;screen.classList.toggle('condensed',next)}
  },{...opts,passive:true})
  gestures(root,screen,dialog,stop.signal,()=>!busy&&!quickLocked(panel))
  root.addEventListener('pointerdown',event=>{
    if(!(event.target as HTMLElement).closest('.capture2')&&!dialog.open)magic.collapse()
  },opts)
  root.addEventListener('focusin',event=>{
    const el=event.target as HTMLElement
    if(el.id==='magic')magic.expand()
    else if(screen.contains(el)&&!el.closest('.capture2'))magic.collapse()
  },opts)
  root.addEventListener('pointermove',event=>{
    if(!event.buttons||!(event.target as Element).closest('.cashplot'))return
    const point=document.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLButtonElement>('.barbtn')
    if(point&&point.dataset.id!==selected)point.click()
  },opts)
  root.addEventListener('keydown',event=>{
    if(event.isComposing||!(event.target as Element).closest('.capture2'))return
    if(event.key==='Escape'&&!quickLocked(panel)){event.preventDefault();magic.reset();magic.paint();magic.collapse()}
    if(event.key==='Enter'&&!event.repeat&&(event.target as Element).matches('input')){
      event.preventDefault();screen.querySelector<HTMLButtonElement>('[data-go=commit]:enabled')?.click()
    }
  },opts)
  root.addEventListener('input',event=>{
    const field=event.target as HTMLInputElement
    if(field.id==='magic'){magic.input(field.value);return}
    if(field.dataset?.edit){magic.edit(field.dataset.edit,field.value);return}
    if((event.target as HTMLElement).id!=='sentence'||quickLocked(panel))return
    request=null;panel=null;updateQuick()
  },opts)
  const resize=()=>{
    resizeComposer(dialog)
    const vv=window.visualViewport
    if(vv){screen.style.setProperty('--visible',vv.height+'px');screen.style.setProperty('--keyboard',Math.max(0,window.innerHeight-vv.height-vv.offsetTop)+'px')}
  }
  window.visualViewport?.addEventListener('resize',resize,opts)
  window.visualViewport?.addEventListener('scroll',resize,opts)
  window.addEventListener('resize',resize,opts)
  root.addEventListener('change',event=>{
    const field=event.target as HTMLSelectElement
    if(field.name==='categoryLanguage'){
      language=field.value==='en'?'en':'id'
      try {window.localStorage.setItem(preference,language);window.localStorage.setItem('fynmate:language',language)} catch { /* Session only */ }
      appearance();dialog.close();render()
    }
    if(field.name==='mode'&&field.form){
      field.form.querySelector<HTMLElement>('[data-columns="split"]')!.hidden=field.value!=='split'
      field.form.querySelector<HTMLElement>('[data-columns="signed"]')!.hidden=field.value==='split'
    }
    if(field.name==='wallet'&&field.form?.dataset.form==='entry'&&editing==='move'){
      const to=field.form.querySelector<HTMLSelectElement>('select[name="to"]')
      if(to)to.innerHTML=walletOptions(destinations(field.value),to.value)
    }
  },opts)
  root.addEventListener('click',click,opts)
  root.addEventListener('submit',submit,opts)
  const retry=()=>{if(cloud && document.visibilityState==='visible' && (book.wallets.length||!loaded))void sync()}
  window.addEventListener('online',retry,opts)
  window.addEventListener('offline',()=>{status='Luring';if(book.wallets.length)render()},opts)
  document.addEventListener('visibilitychange',retry,opts)
  const timer=setInterval(retry,60000)
  void start()
  return ()=>{alive=false;stop.abort();magic.reset();clearInterval(timer);root.replaceChildren()}
}
