import type {Book,Entry,Kind} from './ledger.ts'

export type QuickEntry=Pick<Entry,'kind'|'amount'|'category'|'note'|'day'|'wallet'|'to'>

const months:Record<string,number>={
  jan:1,januari:1,january:1,feb:2,februari:2,february:2,mar:3,maret:3,march:3,
  apr:4,april:4,mei:5,may:5,jun:6,juni:6,june:6,jul:7,juli:7,july:7,
  agu:8,agt:8,agustus:8,aug:8,august:8,sep:9,september:9,okt:10,oktober:10,oct:10,october:10,
  nov:11,november:11,des:12,desember:12,dec:12,december:12
}
const aliases:Record<string,string[]>={
  'Makanan & Minuman':['kopi','coffee','ngopi','makan','minum','restoran','sarapan','lunch','dinner'],
  Transportasi:['transport','bensin','parkir','gojek','grab','ojek','bus','taxi','kereta'],
  Belanja:['belanja','beli','shopping','marketplace'],
  Kesehatan:['obat','dokter','apotek','klinik','rumah sakit'],
  Gaji:['gaji','salary'],Freelance:['freelance','proyek','project'],Hadiah:['hadiah','gift']
}

function validDate(year:number,month:number,day:number){
  const date=new Date(year,month-1,day,12)
  return date.getFullYear()===year&&date.getMonth()===month-1&&date.getDate()===day
}
function dateValue(day:number,month:number,year:number){
  return `${String(year).padStart(4,'0')}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`
}
function parseDate(text:string,reference:Date){
  const named=/\b(?:tgl|tanggal)?\s*(\d{1,2})\s+(jan(?:uari|uary)?|feb(?:ruari|ruary)?|mar(?:et|ch)?|apr(?:il)?|mei|may|jun(?:i|e)?|jul(?:i|y)?|agu(?:stus)?|agt|aug(?:ust)?|sep(?:tember)?|okt(?:ober)?|oct(?:ober)?|nov(?:ember)?|des(?:ember)?|dec(?:ember)?)(?:\s+(\d{4}))?\b/i.exec(text)
  const numeric=/\b(?:tgl|tanggal)?\s*(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?\b/i.exec(text)
  const iso=/\b(\d{4})-(\d{2})-(\d{2})\b/.exec(text)
  let match:RegExpExecArray|null=null,day:number,month:number,year:number,source:string
  if(iso){match=iso;year=Number(iso[1]);month=Number(iso[2]);day=Number(iso[3]);source=iso[0]}
  else if(named){match=named;day=Number(named[1]);month=months[named[2].toLowerCase()];year=Number(named[3]??reference.getFullYear());source=named[0]}
  else if(numeric){match=numeric;day=Number(numeric[1]);month=Number(numeric[2]);year=Number(numeric[3]??reference.getFullYear());source=numeric[0]}
  else return {day:dateValue(reference.getDate(),reference.getMonth()+1,reference.getFullYear()),source:''}
  if(!validDate(year,month,day))throw Error('Tanggal di teks tidak valid.')
  let result=dateValue(day,month,year)
  if(!match[3]&&result>dateValue(reference.getDate(),reference.getMonth()+1,reference.getFullYear())){
    year--;if(!validDate(year,month,day))throw Error('Tanggal di teks tidak valid.')
    result=dateValue(day,month,year)
  }
  return {day:result,source}
}
function extractAmount(text:string){
  const match=/(?<![\w/])(?:rp\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+)(?:\s*(ribu|rb|k))?(?!\w)/i.exec(text)
  if(!match)throw Error('Nominal belum ditemukan. Contoh: kopi 25000 via BCA.')
  const base=Number(match[1].replace(/[.,]/g,''))
  const amount=base*(match[2]?1000:1)
  if(!Number.isSafeInteger(amount)||amount<1||amount>999999999999)throw Error('Nominal harus 1 sampai 999.999.999.999.')
  return {amount,source:match[0]}
}
function pickCategory(book:Book,kind:Kind,text:string){
  const available=book.categories.filter(category=>category.kind===kind&&!category.archived)
  const normalized=text.toLocaleLowerCase('id-ID')
  const matched=available.find(category=>[category.name,...(aliases[category.name]??[])].some(word=>
    new RegExp(`(?:^|[^\\p{L}])${word.replace(/[.*+?^${}()|[\\]\\\\]/g,'\\$&')}(?:$|[^\\p{L}])`,'iu').test(normalized)))
  return matched??available[0]
}

export function parseQuickEntry(text:string,book:Book,reference=new Date()):QuickEntry{
  const source=text.trim()
  if(!source)throw Error('Tulis transaksi terlebih dahulu.')
  const wallets=book.wallets.filter(wallet=>!wallet.archived)
  if(!wallets.length)throw Error('Buat dompet sebelum mencatat transaksi.')
  const amount=extractAmount(source)
  const parsedDate=parseDate(source,reference)
  const normalized=source.toLocaleLowerCase('id-ID')
  const walletMatches=wallets.filter(wallet=>normalized.includes(wallet.name.toLocaleLowerCase('id-ID')))
    .sort((a,b)=>b.name.length-a.name.length)
  const wallet=walletMatches[0]??wallets[0]
  const mentionsWallet=/\b(via|pakai|pake|menggunakan|dari)\b/i.test(source)
  if(mentionsWallet&&!walletMatches.length)throw Error('Dompet yang disebut tidak ditemukan. Periksa nama dompet di Fynmate.')
  const kind:Kind=/\b(gaji|pemasukan|terima|diterima|income|salary|bonus)\b/i.test(source)?'in':'out'
  const category=pickCategory(book,kind,source)
  if(!category)throw Error('Buat kategori aktif terlebih dahulu.')
  const walletPattern=new RegExp(wallet.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i')
  const note=source.replace(amount.source,' ').replace(parsedDate.source,' ').replace(walletPattern,' ')
    .replace(/\b(via|pakai|pake|menggunakan|dari|tgl|tanggal|pada|ribu|rb)\b/gi,' ')
    .replace(/\b\d+(?:[/-]\d+){0,2}\b/g,' ').replace(/\s+/g,' ').replace(/^[\s,;.-]+|[\s,;.-]+$/g,'').trim()
  return {kind,amount:amount.amount,category:category.id,note:note.slice(0,120),day:parsedDate.day,wallet:wallet.id,to:''}
}