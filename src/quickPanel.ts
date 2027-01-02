import {rupiah,type Book} from './ledger.ts'
import {locale,tr} from './locale.ts'
import {btn,categoryName,esc,icon,label,walletName} from './views.ts'
import type {QuickRequest} from './language.ts'
import type {QuickResult} from './quick.ts'

export type PanelState=QuickResult|{state:'sending'|'unknown';title:string}|null
export const quickLocked=(state:PanelState)=>state?.state==='unknown'||state?.state==='sending'||state?.state==='failed'

export function quickForm(request:QuickRequest|null,state:PanelState){
  const text=request?.text??''
  const locked=quickLocked(state)
  const disabled=locked||!text.trim()||state?.state==='wallet'||state?.state==='category'
  const manual=[['in','ArrowDownLeft','Uang masuk'],['out','ArrowUpRight','Uang keluar'],['move','ArrowLeftRight','Transfer']] as const
  return `<div class="manual-actions">${manual.map(([go,symbol,title])=>
    `<button type="button" class="option ${go==='in'?'primary':go==='out'?'purple':''}" data-go="${go}" ${locked?'disabled':''}>${icon(symbol)}<span>${title}</span></button>`).join('')}</div>
    <form class="quick" data-form="quick">
      <label for="sentence">${icon('Sparkles')}<span>Catat dengan AI</span></label>
      <div class="composer"><textarea name="sentence" id="sentence" maxlength="300" rows="1" spellcheck="false" autocomplete="off" aria-describedby="quick-status" placeholder="kopi 25k via BCA tgl 30 des 2026" ${locked?'readonly':''}>${esc(text)}</textarea><button type="submit" class="quick-save" ${disabled?'disabled':''}>Save</button></div>
    </form>
    <div class="response"><div id="quick-status" role="status" aria-live="polite" aria-atomic="true"></div><div class="quick-options"></div></div>`
}

export function quickFeedback(book:Book,state:PanelState){
  let message='',choices=''
  if(!state)return {message,choices}
  if(state.state==='saved'){
    const e=state.entry
    const date=new Date(e.day+'T12:00:00').toLocaleDateString(locale(),{day:'numeric',month:'long',year:'numeric'})
    const pending=book.pending.some(p=>p.table==='entries'&&p.value.id===e.id)
    message=`<strong>${icon('Check')}${tr('Transaksi tersimpan')}</strong><p>${esc(e.note)} · ${label(e.kind)} · ${e.kind==='in'?'+':'−'}${rupiah(e.amount)}</p>
      <p>${walletName(book,e.wallet)} · ${date} · ${categoryName(book,e)}</p>${pending?`<small>${tr('Tersimpan di perangkat. Menunggu sinkronisasi.')}</small>`:''}`
  }else{
    let title=tr(state.title)
    if(state.state==='wallet'&&locale()==='en')title='Choose a wallet to save.'
    message=`<strong>${esc(title)}</strong>`
    if(state.state==='correct'&&state.detail)message+=`<p>${esc(tr(state.detail))}</p>`
    if(state.state==='wallet'||state.state==='category'){
      const go=state.state==='wallet'?'quickWallet':'quickCategory'
      choices=state.options.map(o=>btn(go,esc(state.state==='category'?book.categories.find(c=>c.id===o.id)?.name??o.name:o.name),o.id)).join('')+btn('quickCancel',tr('Batal'))
    }
    if(state.state==='unknown')choices=btn('quickStatus',tr('Periksa status'))
    if(state.state==='failed')choices=btn('quickRetry',tr('Coba lagi'))+btn('quickCancel',tr('Batal'))
  }
  return {message,choices}
}

export function resizeComposer(dialog:HTMLDialogElement){
  const field=dialog.querySelector<HTMLTextAreaElement>('#sentence')
  if(!field || !dialog.open)return
  const viewport=window.visualViewport
  dialog.style.setProperty('--vh',`${viewport?.height??window.innerHeight}px`)
  dialog.style.setProperty('--top',`${viewport?.offsetTop??0}px`)
  field.style.height='auto'
  field.style.height=`${Math.max(50,field.scrollHeight+3)}px`
}
