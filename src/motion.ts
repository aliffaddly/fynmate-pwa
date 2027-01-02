import {rupiah,type Entry} from './ledger.ts'
import {btn,icon} from './views.ts'
import {tr} from './locale.ts'

const motionOK=()=>typeof matchMedia==='function'&&!matchMedia('(prefers-reduced-motion: reduce)').matches
const ease='cubic-bezier(.2,.8,.25,1)'
export function arrive(element:Element|null|undefined,x=0,y=7){
  if(element?.animate&&motionOK())element.animate([{opacity:.4,translate:`${x}px ${y}px`},{opacity:1,translate:'0 0'}],{duration:185,easing:ease})
}

export function countBalance(old:string|undefined,target:HTMLElement|null){
  const next=target?.dataset.balance
  if(!target||!old||!next||old===next||!motionOK())return
  const from=Number(old),to=Number(next),start=performance.now()
  const frame=(now:number)=>{
    if(!target.isConnected)return
    const p=Math.min(1,Math.max(0,(now-start)/240))
    target.textContent=rupiah(p===1?to:Math.round(from+(to-from)*(1-(1-p)**3)))
    if(p<1)requestAnimationFrame(frame)
  }
  frame(start)
}

export function deliver(screen:HTMLElement,from:DOMRect|undefined,entry:Entry){
  if(!from||!motionOK())return
  const row=Array.from(screen.querySelectorAll<HTMLElement>('.activity .entry')).find(r=>r.dataset.id===entry.id)
  if(!row?.animate)return
  const dest=row.getBoundingClientRect(),vv=window.visualViewport
  const visible=(r:DOMRect)=>r.height>0&&r.top>=(vv?.offsetTop??0)&&r.bottom<=(vv?(vv.offsetTop+vv.height):innerHeight)&&r.left>=0&&r.right<=innerWidth
  if(!visible(dest)||!visible(from)||!row.contains(document.elementFromPoint(dest.left+dest.width/2,dest.top+dest.height/2)))return
  const slip=document.createElement('div');slip.className='flying-slip';slip.setAttribute('aria-hidden','true')
  slip.textContent=rupiah(entry.amount);slip.style.top=from.top+'px';slip.style.left=from.left+'px'
  screen.append(slip)
  const flight=slip.animate([{opacity:.96,transform:'scale(1)'},{opacity:0,transform:`translate(${dest.left-from.left}px,${dest.top-from.top}px) scale(.7)`}],{duration:250,easing:ease})
  flight.oncancel=flight.onfinish=()=>slip.remove()
  row.animate([{backgroundColor:'#b79afa66',translate:'0 -5px'},{backgroundColor:'transparent',translate:'0 0'}],{duration:360,delay:90,easing:ease})
}

export function expandRow(screen:HTMLElement,row:HTMLElement,entry:Entry){
  const open=row.getAttribute('aria-expanded')==='true'
  screen.querySelector('.rowmore')?.remove()
  screen.querySelectorAll('.entry[aria-expanded]').forEach(el=>el.setAttribute('aria-expanded','false'))
  if(open)return
  row.setAttribute('aria-expanded','true')
  const controls=btn('edit',icon('Pencil')+tr('Ubah'),entry.id)+btn('duplicate',icon('Plus')+tr('Duplikat'),entry.id)+btn('delete',icon('Trash2')+tr('Hapus'),entry.id)
  row.insertAdjacentHTML('afterend',`<div class="rowmore">${controls}</div>`)
}

export function gestures(root:HTMLElement,screen:HTMLElement,dialog:HTMLDialogElement,signal:AbortSignal,canClose:()=>boolean){
  let start:{x:number;y:number;target:HTMLElement}|undefined
  root.addEventListener('touchstart',event=>{
    const target=(event.target as Element).closest<HTMLElement>('.bankcard,.entry[data-go=detail],.ticket2,dialog>.between:first-child')
    const touch=event.touches[0]
    start=target&&event.touches.length===1?{x:touch.clientX,y:touch.clientY,target}:undefined
  },{passive:true,signal})
  root.addEventListener('touchcancel',()=>{start=undefined},{signal})
  root.addEventListener('touchend',event=>{
    if(!start)return
    const {target,x,y}=start;start=undefined
    const dx=event.changedTouches[0].clientX-x,dy=event.changedTouches[0].clientY-y
    if(target.parentElement===dialog&&dy>85&&Math.abs(dx)<40&&canClose()&&!dialog.querySelector<HTMLInputElement>('#sentence')?.value.trim()){
      event.preventDefault();dialog.querySelector<HTMLButtonElement>('[data-go=close]')?.click();return
    }
    if(Math.abs(dx)<60||Math.abs(dy)>35)return
    if(target.matches('.bankcard')){
      event.preventDefault();screen.querySelector<HTMLButtonElement>(dx<0?'[data-go=nextw]':'[data-go=prevw]')?.click()
    }else if(target.matches('.entry')){event.preventDefault();target.click()}
    else if(target.matches('.ticket2')){
      event.preventDefault();screen.querySelector<HTMLButtonElement>(dx<0?'[data-go=next]':'[data-go=prev]')?.click()
    }
  },{passive:false,signal})
}
