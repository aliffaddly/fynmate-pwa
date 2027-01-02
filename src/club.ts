import {active,balances,progress,rupiah,spending,sum,today,totals,type Book} from './ledger.ts'
import {dueItems} from './repeat.ts'
import {locale,tr} from './locale.ts'
import {btn,budgetList,dateLabel,esc,icon,monthName,rows} from './views.ts'

export const say=(id:string,en:string)=>locale()==='en'?en:id
const arrow=(go:string,title:string)=>`<button class="round" data-go="${go}" aria-label="${title}" title="${title}">${icon('ArrowRight')}</button>`
const receiptArt='<img class="art" src="/receipt.svg" width="260" height="210" alt="">'

export function weekData(b:Book,month:string,now=today()){
  const end=new Date(month+'-01T12:00:00')
  if(now.startsWith(month))end.setDate(Number(now.slice(-2)))
  else end.setMonth(end.getMonth()+1,0)
  const days=new Map<string,{day:string;in:number;out:number}>()
  for(let offset=6;offset>=0;offset--){
    const d=new Date(end);d.setDate(d.getDate()-offset)
    const day=today(d)
    days.set(day,{day,in:0,out:0})
  }
  for(const e of b.entries){
    const slot=days.get(e.day)
    if(slot&&!e.voided&&e.kind!=='move')slot[e.kind]=sum([slot[e.kind],e.amount])
  }
  return [...days.values()]
}

export function cashPlot(b:Book,month:string,selected:string){
  const days=weekData(b,month),max=Math.max(1,...days.flatMap(d=>[d.in,d.out]))
  const current=days.find(d=>d.day===selected)??days[6]
  const bars=days.map(d=>{
    const label=`${dateLabel(d.day)}: ${tr('Masuk')} ${rupiah(d.in)}, ${tr('Keluar')} ${rupiah(d.out)}`
    return `<button type="button" class="barbtn ${d===current?'pick':''}" data-go="chart" data-id="${d.day}" data-in="${d.in}" data-out="${d.out}" aria-pressed="${d===current}" aria-label="${label}" title="${label}">
      <span class="twins">${[d.in,d.out].map((n,i)=>`<i class="b${i}" style="height:${n?Math.max(5,n/max*100):1}%"></i>`).join('')}</span><small>${d.day.slice(-2)}</small></button>`
  }).join('')
  return `<div class="cashplot">${bars}</div><div class="chartread" aria-live="polite"><b>${dateLabel(current.day)}</b><span>${tr('Masuk')} ${rupiah(current.in)}</span><span>${tr('Keluar')} ${rupiah(current.out)}</span></div>`
}

export function walletStack(b:Book,slide:number,hidden:boolean){
  const wallets=b.wallets.filter(w=>!w.archived),index=slide%Math.max(1,wallets.length),w=wallets[index]
  const pager=(next:boolean)=>`<button data-go="${next?'nextw':'prevw'}" aria-label="${next?say('Dompet berikutnya','Next wallet'):say('Dompet sebelumnya','Previous wallet')}" ${wallets.length<2?'disabled':''}>${next?'&rsaquo;':'&lsaquo;'}</button>`
  return `<div class="secthead"><div><small class="overline">WALLET STACK</small><h2>${say('Dompetmu','Your wallets')}</h2></div>
    <div class="pager">${pager(false)}<small>${w?index+1:0}/${wallets.length}</small>${pager(true)}</div></div>
    ${w?`<button class="bankcard" data-go="walletForm" data-id="${esc(w.id)}"><span class="banktop">${icon(w.type==='bank'?'Landmark':w.type==='cash'?'Banknote':'Wallet')}<b>${esc(w.name)}</b><i>F / M</i></span><small>${say('Saldo dompet','Wallet balance')}</small><strong>${hidden?'••••••':rupiah(balances(b).get(w.id)!)}</strong></button>`:btn('walletForm',tr('Buat dompet'))}`
}

function captureDock(){
  const shortcuts=[['in','ArrowDownLeft','Masuk'],['out','ArrowUpRight','Keluar'],['move','ArrowLeftRight','Transfer']] as const
  return `<section class="capture2" aria-label="Magic Capture">
    <div class="caphead"><span class="seal">${icon('Sparkles')}</span><div><small class="overline">${tr('Catat dengan AI')}</small><h2>Magic Capture</h2></div></div>
    <div class="typebar"><input id="magic" maxlength="300" autocomplete="off" placeholder="kopi 25k via BCA" aria-label="Magic Capture" enterkeyhint="done">
    <button type="button" data-go="sample" title="${say('Isi contoh','Try example')}" aria-label="${say('Isi contoh','Try example')}">${icon('Sparkles')}</button>
    <button type="button" data-go="collapse" aria-label="${say('Ciutkan struk','Collapse receipt')}">${icon('X')}</button></div>
    <div id="smart" aria-live="polite"></div><div class="fast">${shortcuts.map(([go,ic,n])=>btn(go,icon(ic)+tr(n))).join('')}</div></section>`
}

export function livingHome(b:Book,month:string,period:string,cycle:number,hidden:boolean,slide:number,selected:string){
  const t=totals(b,month),wallets=b.wallets.filter(w=>!w.archived)
  const current=active(b).filter(e=>e.day.startsWith(month+'-')).sort((a,c)=>c.day.localeCompare(a.day))
  const recent=current.slice(0,4)
  const loggedDays=new Set(current.map(e=>e.day)).size
  const milestone=loggedDays>=7?`<small class="milestone">${icon('Sparkles')}${loggedDays} ${say('hari tercatat','days logged')}</small>`:''
  const now=new Date(),h=now.getHours(),greet=h<11?say('Pagi','Morning'):h<15?say('Siang','Afternoon'):h<19?say('Sore','Afternoon'):say('Malam','Evening')
  const day=now.toLocaleDateString(locale(),{weekday:'long',day:'numeric',month:'long'})
  const due=dueItems(b).length,eye=tr(hidden?'Tampilkan saldo':'Sembunyikan saldo')
  const budget=progress(b,period).length?budgetList(b,period,true,cycle):btn('budgetForm',say('Tetapkan batas pertama','Set your first limit'))
  return `<div class="living"><div class="salute"><div><small class="overline">${day}</small><h1>${greet}, Mate<span>.</span></h1></div>
    <div class="month-actions"><button data-go="prev" aria-label="Bulan sebelumnya">&lsaquo;</button><button data-go="month" class="periodchip">${icon('CalendarDays')}${monthName(month)}</button><button data-go="next" aria-label="Bulan berikutnya">&rsaquo;</button></div></div>
    <div class="workgrid"><div class="ledger">
    <section class="ticket2"><div class="ticketbody"><div class="serial">FYN / BALANCE <i></i> 01</div>
    <div class="balname">${tr('Total saldo')}<button class="eye" data-go="toggleBalance" aria-label="${eye}" title="${eye}">${icon(hidden?'EyeOff':'Eye')}</button></div>
    <strong id="livemoney" ${!hidden&&rupiah(t.balance).length>12?'data-large':''} data-balance="${hidden?'':t.balance}">${hidden?'••••••':rupiah(t.balance)}</strong><small>${wallets.length} ${say('dompet aktif','active wallets')}</small></div>
    <div class="ticketart">${receiptArt}</div><div class="stub">${(['in','out'] as const).map(k=>`<div>${icon(k==='in'?'ArrowDownLeft':'ArrowUpRight')}<span>${tr(k==='in'?'Masuk':'Keluar')}<b>${rupiah(t[k])}</b></span></div>`).join('')}</div></section>
    <section class="cash"><div class="secthead"><div><small class="overline">CASH FLOW</small><h2>${tr('Arus kas')}</h2></div>${arrow('report',tr('Laporan'))}</div><div class="plot">${cashPlot(b,month,selected)}</div></section>
    <section class="activity"><div class="between title"><h2>${say('Riwayat terbaru','Recent activity')}</h2>${btn('history',say('Semua','All')+icon('ArrowRight'),'','plain')}</div>${rows(b,recent)}</section></div>
    <div class="companion">${captureDock()}<section class="walletstage" aria-live="polite">${walletStack(b,slide,hidden)}</section>
    <section class="minibudget"><div class="secthead"><h2>${tr('Anggaran')}</h2>${arrow('budget',tr('Anggaran'))}</div>${budget}</section>
    ${due?btn('repeat',icon('Repeat2')+tr('Tinjau jatuh tempo')+` (${due}${due===50?'+':''})`,'','due'):''}
    ${btn('story',`<span><small class="overline">MONTHLY STORIES</small><b>${monthName(month)}</b>${milestone}</span>`+icon('ArrowRight'),'','storylink')}</div></div></div>`
}

export function monthStory(b:Book,month:string,index:number){
  const t=totals(b,month),top=[...spending(b,month)].sort((a,c)=>c[1]-a[1])[0]
  const slides=[
    [say('Yang masuk','Money in'),rupiah(t.in),say('Total pemasukan bulan ini.','Total income this month.')],
    [say('Paling banyak untuk','Top spending'),top?esc(b.categories.find(c=>c.id===top[0])?.name??tr('Lainnya')):'-',top?rupiah(top[1]):tr('Belum ada pengeluaran.')],
    [say('Arus kas bersih','Net cash flow'),rupiah(t.in-t.out),say('Pemasukan dikurangi pengeluaran. Transfer tidak dihitung.','Income minus spending, excluding transfers.')]
  ]
  const [heading,amount,caption]=slides[index]
  return `<div class="storyslide s${index}" aria-live="polite"><div class="serial">FYN / RECAP · 0${index+1} / 03</div>${receiptArt}<small>${monthName(month)}</small><h3>${heading}</h3><strong>${amount}</strong><p>${caption}</p></div>
    <div class="storyctrl"><button data-go="storyback" aria-label="${say('Sebelumnya','Previous')}">&lsaquo;</button>${btn('storynext',index===2?say('Selesai','Done'):say('Lanjut','Next')+icon('ArrowRight'))}</div>`
}
