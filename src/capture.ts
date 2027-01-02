import {today,type Book} from './ledger.ts'
import {propose,type QuickRequest,type Review} from './language.ts'
import type {CaptureInput,CaptureResult} from '../supabase/functions/magic-capture/vocabulary.ts'
import {newQuickRequest,receiptEntry} from './quick.ts'
import {quickFeedback,quickLocked,type PanelState} from './quickPanel.ts'
import {btn,esc,icon,label,option} from './views.ts'
import {tr,translateUI} from './locale.ts'
import {say} from './club.ts'

export function capture(screen:HTMLElement,raw:()=>Book,display:()=>Book,load?:(input:CaptureInput)=>Promise<CaptureResult>){
  let help='',loading=false,cooldown=0
  let text='',draft:QuickRequest|null=null,review:Review|null=null,feedback:PanelState=null
  let timer:ReturnType<typeof setTimeout>|undefined,aiTimer:ReturnType<typeof setTimeout>|undefined,locked=false
  const field=()=>screen.querySelector?.<HTMLInputElement>('#magic')
  const dock=()=>screen.querySelector?.<HTMLElement>('.capture2')
  function validate(){
    if(!draft||!review)return false
    let message=''
    try{receiptEntry(raw(),draft,review)}catch(e){message=tr((e as Error).message)}
    const error=screen.querySelector<HTMLElement>('#smart .warn')
    const button=screen.querySelector<HTMLButtonElement>('[data-go=commit]')
    if(error)error.textContent=message||(feedback?.state==='correct'?tr(feedback.title):'')
    if(button)button.disabled=!!message||locked
    return !message&&!locked
  }
  function receipt(){
    if(locked){const fb=quickFeedback(display(),feedback);return `<div class="clarify">${fb.message}${fb.choices}</div>`}
    if(!text.trim())return ''
    if(!draft)return `<div class="reading">${say('Membaca…','Reading…')}</div>`
    const result=propose(draft,raw()),b=display()
    if(result.state!=='proposal'){
      const prompt=result.state==='wallet'?say('Pilih dompet','Choose a wallet'):result.title==='Gunakan tombol Transfer di atas.'?say('Gunakan tombol Transfer.','Use Transfer.'):tr(result.title)
      const options=result.state==='correct'?`<p>${esc(tr(result.detail??''))}</p>`:result.options.map(o=>btn(result.state==='wallet'?'pickWallet':'pickCategory',esc(result.state==='wallet'?o.name:b.categories.find(c=>c.id===o.id)?.name??o.name),o.id)).join('')
      const ask=load?`<button data-go="assist" ${loading?'disabled':''}>${icon('Sparkles')}${loading?say('Menyusun draf…','Drafting…'):say('Coba Gemini','Try Gemini')}</button>`:''
      return `<div class="clarify"><strong>${esc(prompt)}</strong>${ask}${help?`<p>${help}</p>`:''}${options}${btn('discard',tr('Batal'))}</div>`
    }
    const {name,type,amount,date,walletId,category}=result.entry
    review??={amount:String(amount),date,walletId,category}
    const select=(key:'walletId'|'category',items:{id:string;name:string}[])=>`<select data-edit="${key}"><option value="" disabled ${items.some(c=>c.id===review![key])?'':'selected'}>${say('Pilih','Choose')}</option>${items.map(c=>option(c.id,c.name,review![key])).join('')}</select>`
    return `<section class="smartpaper"><div class="serial">SMART RECEIPT <i></i> ${draft.ai?'Gemini':say('Draf','Draft')}</div>
      <b>${esc(name)} <small>${label(type)}</small></b><div class="chips">
      <label>${tr('Nominal (Rp)')}<input data-edit="amount" inputmode="numeric" maxlength="20" value="${esc(review.amount)}"></label>
      <label>${tr('Dompet')}${select('walletId',b.wallets.filter(w=>!w.archived))}</label>
      <label>${tr('Kategori')}${select('category',b.categories.filter(c=>!c.archived&&c.kind===type))}</label>
      <label>${tr('Tanggal')}<input type="date" data-edit="date" max="${today()}" value="${esc(review.date)}"></label></div>
      <small class="warn" role="status"></small><div class="commit"><button data-go="discard" aria-label="${tr('Batal')}">${icon('X')}</button>
      <button data-go="commit">${icon('Check')}${say('Simpan','Save')}</button></div></section>`
  }
  function paint(){
    const f=field(),container=dock()
    if(!f||!container)return
    if(f.value!==text)f.value=text
    f.readOnly=locked
    container.classList.toggle('pending',locked)
    container.classList.toggle('has-text',!!text.trim())
    container.querySelectorAll<HTMLButtonElement>('.fast button,[data-go=sample]').forEach(b=>b.disabled=locked)
    const slot=container.querySelector<HTMLElement>('#smart')!
    const waiting=!!text.trim()&&!draft
    slot.inert=waiting
    slot.setAttribute('aria-busy',String(waiting))
    if(waiting&&slot.querySelector('.smartpaper,.clarify'))return
    const oldHeight=slot.offsetHeight
    slot.innerHTML=translateUI(receipt())
    if(slot.querySelector('.smartpaper'))validate()
    if(typeof matchMedia==='function'&&slot.animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
      slot.getAnimations().forEach(a=>a.cancel())
      const height=slot.offsetHeight
      if(height&&Math.abs(height-oldHeight)>12)slot.animate([{height:oldHeight+'px',overflow:'clip'},{height:height+'px',overflow:'clip'}],{duration:160,easing:'cubic-bezier(.2,.8,.25,1)'})
    }
  }
  function reset(){
    if(timer!==undefined)clearTimeout(timer)
    if(aiTimer!==undefined)clearTimeout(aiTimer)
    timer=undefined;aiTimer=undefined;text='';review=null;draft=null;feedback=null;locked=false;help='';loading=false
    dock()?.classList.remove('expanded')
  }
  function input(value:string){
    if(locked)return
    reset();text=value;dock()?.classList.add('expanded');paint()
    if(text.trim())timer=setTimeout(()=>{
      draft=newQuickRequest(raw(),text);timer=undefined;paint()
    },110)
    if(text.trim()&&load)aiTimer=setTimeout(()=>{
      aiTimer=undefined
      if(draft&&propose(draft,raw()).state!=='proposal')void assist(false)
    },750)
  }
  function edit(key:string,value:string){
    if(locked||!review||!Object.hasOwn(review,key))return
    review={...review,[key]:value};feedback=null;validate()
  }
  function choose(wallet:boolean,id:string){
    if(locked||!draft)return
    const result=propose(draft,raw())
    if(result.state!==(wallet?'wallet':'category')||!result.options.some(c=>c.id===id))return
    draft={...draft,[wallet?'walletId':'categoryId']:id};review=null;feedback=null;help='';loading=false;paint()
    dock()?.querySelector<HTMLElement>('.clarify button,[data-go=commit]')?.focus({preventScroll:true})
  }
  function commit(){
    if(!draft||!review||!validate())return null
    return {...draft,review:{...review}}
  }
  function status(value:PanelState){
    if(value?.state==='saved'){reset();paint();return}
    feedback=value;locked=quickLocked(value)
    const save=dock()?.querySelector<HTMLButtonElement>('[data-go=commit]')
    if(value?.state==='sending'&&save){
      dock()!.classList.add('pending');field()!.readOnly=true
      dock()!.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement>('.smartpaper :is(input,select,button)').forEach(c=>c.disabled=true)
      save.textContent=tr(value.title);return
    }
    paint()
  }
  function recover(saved:QuickRequest,value:PanelState){
    reset();text=saved.text;draft=saved;review=saved.review??null;status(value)
  }
  function collapse(){
    if(locked)return
    dock()?.classList.remove('expanded')
    if(dock()?.contains(document.activeElement))(document.activeElement as HTMLElement)?.blur()
  }
  async function assist(focus=true){
    if(!load||!draft||locked||loading||review)return
    const current=draft
    loading=true;paint()
    try{
      if(Date.now()<cooldown)throw Error('magic-capture:429:client-cooldown')
      const book=raw(),wallets=book.wallets.filter(wallet=>!wallet.archived),categories=book.categories.filter(category=>!category.archived)
      const result=await load({text:current.text,day:current.day,wallets:wallets.map(wallet=>wallet.name),categories:categories.map(({name,kind})=>({name,kind}))})
      if(current!==draft)return
      const wallet=wallets[result.walletIndex],category=categories[result.categoryIndex]
      if(result.flow==='unsupported'||!wallet||!category||category.kind!==result.flow){
        help=say('Gemini belum bisa memastikan transaksi ini. Lengkapi kalimat atau pilih manual.','Gemini could not confirm this transaction. Complete the sentence or choose manually.')
      }else{
        draft={...current,ai:{type:result.flow,name:result.name,amount:result.amount,date:result.date,walletId:wallet.id,categoryId:category.id}}
        help=''
      }
    }catch(error){
      if(current!==draft)return
      cooldown=Date.now()+60000
      const reason=error instanceof Error?error.message:''
      if(reason==='magic-capture:401')help=say('Sesi penguji tidak valid. Masuk ulang dengan akun Google yang disetujui.','Tester session is invalid. Sign in again with an approved Google account.')
      else if(reason==='magic-capture:403')help=say('Akses Gemini ditolak. Periksa origin aplikasi dan UUID penguji di secret FYNMATE_TESTERS.','Gemini access was denied. Check the app origin and tester UUID in the FYNMATE_TESTERS secret.')
      else if(reason==='magic-capture:429:quota')help=say('Kuota Gemini tercapai. Periksa kuota model atau tunggu kuota pulih.','Gemini quota reached. Check model quota or wait for it to reset.')
      else if(reason==='magic-capture:429:cooldown'||reason==='magic-capture:429:client-cooldown')help=say('Gemini sedang jeda setelah terlalu banyak percobaan. Tunggu 60 detik sebelum mencoba lagi.','Gemini is cooling down after repeated attempts. Wait 60 seconds before trying again.')
      else if(reason==='magic-capture:429')help=say('Gemini membatasi permintaan. Tunggu 60 detik, lalu coba lagi.','Gemini rate-limited the request. Wait 60 seconds, then try again.')
      else if(reason==='magic-capture:503')help=say('Fungsi Gemini belum siap. Periksa secrets dan log Edge Function magic-capture.','Gemini function is not ready. Check its secrets and the magic-capture Edge Function logs.')
      else if(reason==='magic-capture:400')help=say('Fungsi Gemini mungkin belum diperbarui. Deploy ulang magic-capture, lalu muat ulang aplikasi.','Gemini function may be outdated. Redeploy magic-capture, then reload the app.')
      else if(/^magic-capture:\d+$/.test(reason))help=say(`Fungsi Gemini membalas HTTP ${reason.split(':')[1]}. Periksa log Edge Function magic-capture.`,`Gemini function returned HTTP ${reason.split(':')[1]}. Check the magic-capture Edge Function logs.`)
      else help=say('Gemini tidak tersedia. Periksa koneksi dan origin aplikasi; mode lokal tetap aktif.','Gemini unavailable. Check the connection and app origin; local mode is still active.')
    }
    loading=false;paint()
    if(focus&&dock()?.classList.contains?.('expanded'))dock()?.querySelector<HTMLElement>('[data-go=commit],.clarify button')?.focus({preventScroll:true})
  }
  return {paint,reset,input,edit,choose,commit,status,recover,collapse,field,assist,expand:()=>dock()?.classList.add('expanded')}
}
