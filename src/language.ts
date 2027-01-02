import type {Book,Flow} from './ledger.ts'

export type Review = {amount:string;date:string;walletId:string;category:string}
export type QuickRequest = {id:string; text:string; day:string; epoch:string; walletId?:string; categoryId?:string;review?:Review;ai?:{type:Flow;name:string;amount:number;date:string;walletId:string;categoryId:string}}
export type QuickPrompt = {state:'correct'; title:string; detail?:string} |
  {state:'wallet'|'category'; title:string; options:{id:string; name:string}[]}
type Parsed = QuickPrompt | {state:'proposal'; entry:{name:string; type:Flow; amount:number; date:string; walletId:string; category:string}}

export const propose = (() => {
  const months = ['januari','februari','maret','april','mei','juni','juli','agustus','september','oktober','november','desember'];
  const aliases = new Map<string,number>();
  months.forEach((name,i)=>aliases.set(name,i+1).set(name.slice(0,3),i+1));
  aliases.set('agt',8).set('sept',9).set('pebruari',2);
  const monthPattern = [...aliases.keys()].join('|');
  const pad = (n:string|number) => String(n).padStart(2,'0');
  const iso = (year:string, month:string|number, day:string) => `${year}-${pad(month)}-${pad(day)}`;
  function validDate(value:string) {
    if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
    const d = new Date(value+'T00:00:00Z');
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === value;
  }

  // Small, inspectable training set. Exact words only: no fuzzy matching of money or wallets.
  const samples:[Flow,string,string][] = [
    ['out','Food & Bev','kopi|ngopi|cappuccino|latte|teh|matcha|minum|minuman|makan siang|makan malam|sarapan|makanan|nasi goreng|bakso|mie|ayam|pizza|roti|jajan|cemilan|gofood|grabfood|restoran|warung|kafe|es krim|kopi susu'],
    ['out','Transportasi','ojek|gojek|goride|gocar|grab|grabcar|grabbike|ojol|bensin|parkir|tol|taksi|bus|kereta|mrt|krl|transportasi|angkot|bbm'],
    ['out','Belanja','belanja|sembako|supermarket|minimarket|indomaret|alfamart|baju|sepatu|shopee|tokopedia|sayuran'],
    ['out','Tagihan','tagihan|listrik|internet|wifi|pulsa|sewa kos|kontrakan|cicilan|token pln|pdam|asuransi'],
    ['out','Kesehatan','obat|dokter|klinik|apotek|vitamin|kesehatan|rumah sakit'],
    ['out','Hiburan','nonton|bioskop|konser|netflix|spotify|hiburan|liburan'],
    ['in','Gaji','gaji|gajian|salary|upah|payroll'],
    ['in','Bonus','bonus|thr|insentif|komisi'],
    ['in','Freelance','freelance|honor|honorarium|freelancing'],
    ['in','Penjualan','jualan|penjualan|menjual|jual'],
    ['in','', 'terima|diterima|dapat|dapet|income|masuk|pemasukan|pendapatan|menerima|dibayar|refund|cashback'],
    ['out','', 'beli|membeli|keluar|pengeluaran|bayar|membayar|belikan|beliin|pengeluaran|biaya|bayaran untuk']
  ];
  const tokens = (text:string) => new Set((text.toLowerCase().match(/[\p{L}]+/gu) || []).map(w => w.replace(/^(.{4,})(?:nya|ku|mu)$/,'$1')));
  const training = samples.flatMap(([type,category,phrases]) => phrases.split('|').map(phrase => ({type,category,words:tokens(phrase)})));

  // Nearest example by cosine similarity over binary bag-of-words features.
  // Abstain if more than one direction or category has evidence.
  function classify(text:string) {
    const words = tokens(text);
    const matches = training.map(({words:features,...label}) => {
      const common = [...features].filter(w => words.has(w)).length;
      return {...label, score:common/Math.sqrt(features.size*words.size || 1), complete:common === features.size};
    }).filter(m => m.complete).sort((a,b) => b.score-a.score);
    const types = new Set(matches.map(m => m.type));
    const categories = new Set(matches.map(m => m.category).filter(Boolean));
    return {type:types.size === 1 ? matches[0].type : null,
      category:categories.size === 1 ? [...categories][0] : null};
  }

  const correction = (title:string,detail='') => ({state:'correct' as const,title,detail});
  const badDate = () => correction('Tanggal belum lengkap atau tidak valid.', 'Tulis tanggal lengkap, misalnya 30 Desember 2026.');
  function extractDate(text:string, fallback:string) {
    const pattern = new RegExp(`\\b(?:(?:tgl\\.?|tanggal|pada)\\s+)?(?:(\\d{1,2})\\s+(${monthPattern})\\s+(\\d{4})|(\\d{4})-(\\d{2})-(\\d{2})|(\\d{1,2})[/-](\\d{1,2})[/-](\\d{4}))\\b`,'i');
    const m = text.match(pattern);
    let date = fallback;
    if (m) {
      if (m[1]) date = iso(m[3],aliases.get(m[2].toLowerCase())!,m[1]);
      else if (m[4]) date = iso(m[4],m[5],m[6]);
      else date = iso(m[9],m[8],m[7]);
      text = text.replace(pattern,' ');
    }
    const incomplete = new RegExp(`\\b(${monthPattern}|tgl|tanggal|kemarin|kemaren|besok|lusa|tadi malam|senin|selasa|rabu|kamis|jumat|sabtu|minggu|bulan lalu)\\b|\\d[/-]\\d`,'i');
    if (!validDate(date) || incomplete.test(text) || (m && /\bhari ini\b/i.test(text))) return badDate();
    return {date,text:text.replace(/\bhari ini\b/i,' ')};
  }

  function amount(value:string) {
    if (typeof value !== 'string') return null;
    const m = value.trim().match(/^(?:rp\.?\s*)?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,6}))?\s*(k|rb|ribu|jt|juta|rupiah)?$/i);
    if (!m) return null;
    const suffix = (m[3] || '').toLowerCase();
    const digits = ['jt','juta'].includes(suffix) ? 6 : ['k','rb','ribu'].includes(suffix) ? 3 : 0;
    if ((m[2] || '').length > digits) return null;
    const n = Number(m[1].replaceAll('.','') + (m[2] || '').padEnd(digits,'0'));
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  const equal = (a:string,b:string) => a.toLowerCase() === b.toLowerCase();
  const escape = (text:string) => text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const clean = (text:string) => text.replace(/\s+/g,' ').replace(/^[\s,.:;]+|[\s,.:;]+$/g,'');

  return function parse({text, day, walletId, categoryId,ai}:QuickRequest, catalog:Pick<Book,'wallets'|'categories'>):Parsed {
    const wallets = catalog.wallets.filter(w=>!w.archived);
    if(ai){
      const wallet=wallets.find(w=>w.id===ai.walletId)
      const category=catalog.categories.find(c=>c.id===ai.categoryId&&!c.archived&&c.kind===ai.type)
      if(!wallet||!category||!['in','out'].includes(ai.type)||!Number.isSafeInteger(ai.amount)||ai.amount<=0||
        !ai.name.trim()||ai.name.length>120||!validDate(ai.date)||ai.date>day)return correction('Draf Gemini tidak valid. Periksa transaksi secara manual.')
      return {state:'proposal',entry:{name:ai.name,type:ai.type,amount:ai.amount,date:ai.date,walletId:wallet.id,category:category.id}}
    }
    if (typeof text !== 'string' || !text.trim() || text.length > 300) return correction('Tulis satu transaksi, maksimal 300 karakter.');
    if (/(?:^|\s)[.,]\d/.test(text)) return correction('Periksa penulisan nominal.', 'Contoh: 25k atau Rp25.000.');
    text = clean(text);
    if (/\b(transfer|tf|trf|pindah(?:kan)?|kirim uang)\b|\bdari\b.+\bke\b/i.test(text)) return correction('Gunakan tombol Transfer di atas.');
    if (/[$\u20ac\u00a3\u00a5]|\b(usd|sgd|eur|dolar|dollar|ringgit|yen|myr|aud|gbp|jpy|baht|yuan|cny|hkd)\b/i.test(text)) return correction('Gunakan rupiah untuk satu transaksi.');
    if (/\b(batal|jangan|tidak|bukan|belum|rencana|akan)\b|[?;]|\.\s+[A-Za-z]/i.test(text.replace(/\b(?:rp|tgl)\./gi,''))) return correction('Tulis satu transaksi yang sudah terjadi.');
    const parsed = extractDate(text,day);
    if ('state' in parsed) return parsed;
    text = parsed.text;
    if (/[-\u2212\u2013\u2014]\s*(?:rp\.?\s*)?\d|\b(?:minus|negatif)\b|\(\s*(?:rp\.?\s*)?\d/i.test(text)) return correction('Nominal harus lebih dari nol.');
    const numbers = [...text.matchAll(/(?:rp\.?\s*)?\d+(?:[.,]\d+)*(?:\s*(?:ribu|rupiah|juta|rb|jt|k))?\b/gi)];
    if (!numbers.length) return correction(/\bkopi\b/i.test(text) ? 'Berapa harga kopinya?' : 'Berapa nominalnya?', 'Tambahkan nominal, misalnya “25k”, lalu tekan Save.');
    if (numbers.length !== 1) return correction('Tulis satu nominal untuk satu transaksi.');
    const money = amount(numbers[0][0]);
    text = clean(text.replace(numbers[0][0],' '));
    if (!money || /\d|\brp\b|[+%]|\b(miliar|milyar|triliun)\b/i.test(text)) return correction('Gunakan satu nominal rupiah lebih dari nol.', 'Contoh: 25k, 25rb, 25.000 atau Rp25.000.');

    const explicit = text.match(/\bkategori\s*:?\s+(.+?)(?=\s+\b(?:via|lewat|pakai|dari|dengan|ke|di)\b|$)/i);
    if (explicit) text = clean(text.replace(explicit[0],' '));
    const primary = /\b(?:via|lewat|melalui|pakai|pake|menggunakan|dari dompet|dompet)\s+(.+)$/i;
    const secondary = /\b(?:dari|ke|di|dengan)\s+(.+)$/i;
    const mentioned = text.match(primary) || text.match(secondary);
    let keyword = mentioned ? clean(mentioned[1]) : '';
    if (mentioned) text = clean(text.replace(mentioned[0],' '));
    if (!mentioned) {
      if (/\b(via|lewat|melalui|pakai|pake|dompet|dari|ke|dengan)$/i.test(text)) return correction('Lengkapi nama dompet.');
      const names = wallets.flatMap(w => [w.name,w.name.split(' ')[0]]).sort((a,b) => b.length-a.length);
      for (const name of names) {
        const pattern = new RegExp(`(?:^|\\s)(${escape(name)})(?=\\s|$)`,'i');
        const hit = text.match(pattern);
        if (hit) {
          keyword = hit[1];
          text = clean(text.replace(pattern,' '));
          if (names.some(n => new RegExp(`(?:^|\\s)${escape(n)}(?=\\s|$)`,'i').test(text))) return correction('Sebut satu dompet saja.');
          break;
        }
      }
    }
    const exact = wallets.filter(w => equal(w.name,keyword));
    const options = exact.length ? exact : wallets.filter(w => !keyword || w.name.toLowerCase().startsWith(keyword.toLowerCase()+' '));
    if (!options.length) return correction('Dompet tidak ditemukan.', 'Periksa nama dompet yang tersedia.');
    const typeHint = /\b(?:uang )?(masuk|keluar)\b/i.exec(text);
    const guess = classify(text+' '+(explicit?.[1] || ''));
    const type = typeHint && !(/\bmasuk\b/i.test(text) && /\bkeluar\b/i.test(text)) ? (equal(typeHint[1],'masuk') ? 'in':'out') : guess.type;
    if (!type) return correction('Ini uang masuk atau keluar?', 'Sebut “uang masuk” atau “uang keluar” di kalimatmu.');
    const available = catalog.categories.filter(c=>!c.archived && c.kind===type);
    if (!available.length) return correction('Tidak ada kategori aktif.');
    const requested = explicit ? clean(explicit[1]) : guess.category;
    const food = ['Food & Bev','Makanan & Minuman','Food & Drinks'];
    let selected = available.find(c=>categoryId ? c.id===categoryId : requested && equal(c.name,requested));
    if (!selected && !categoryId && requested && food.some(s=>equal(s,requested))) {
      const matches=available.filter(c=>food.some(s=>equal(s,c.name)));
      if(matches.length===1) selected=matches[0];
    }
    const wallet = walletId ? options.find(w => w.id === walletId) : keyword && options.length === 1 ? options[0] : null;
    if (!wallet) return {state:'wallet', title:keyword ? `${keyword} yang mana? Pilih dompet untuk menyimpan.` : 'Pilih dompet untuk menyimpan.',options:options.map(w => ({id:w.id,name:w.name}))};
    if (!selected) return {state:'category',title:type==='in'?'Pilih kategori uang masuk.':'Pilih kategori uang keluar.',options:available.map(({id,name}) => ({id,name}))};
    const name = clean(text.replace(/\b(?:uang\s+)?(?:masuk|keluar)\b|\b(?:sebesar|seharga|senilai|sejumlah|nominal|harga)\b/gi,' ')) || selected.name;
    return {state:'proposal',entry:{name,type,amount:money,date:parsed.date,walletId:wallet.id,category:selected.id}};
  }
})();
