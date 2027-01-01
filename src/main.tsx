import React, {useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {createClient, type Session} from '@supabase/supabase-js'
import {mount, type Cloud} from './workspace.ts'
import {checkedData} from './files.ts'
import './style.css'

const url=import.meta.env.VITE_SUPABASE_URL as string|undefined
const key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string|undefined
const api=url && /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) && key?.startsWith('sb_publishable_') && !key.includes('REPLACE_ME')
  ?createClient(url,key,{auth:{flowType:'pkce',persistSession:true,detectSessionInUrl:true}}):null

function Workspace({session}:{session:Session}) {
  const host=useRef<HTMLDivElement>(null)
  const id=session.user.id
  useEffect(()=>{
    const client=api
    if(!client || !host.current) return
    const cloud:Cloud={
      key:`${url}:${id}`,email:session.user.email??'Google',
      async parseEntry(text,today,wallets,categories){
        const {data,error}=await client.functions.invoke('parse-transaction',{body:{text,today,wallets,categories}})
        if(error){
          const context=(error as {context?:unknown}).context
          let message=typeof data?.error==='string'?data.error:''
          if(!message&&context instanceof Response){
            try {const body=await context.clone().json();if(typeof body?.error==='string')message=body.error}catch{}
            if(!message&&context.status===404)message='AI belum siap: deploy Supabase Edge Function parse-transaction terlebih dahulu.'
            if(!message&&context.status===401)message='Sesi login tidak valid. Keluar lalu masuk kembali.'
          }
          if(!message)message=error.message.includes('Failed to send a request')
            ?'Tidak dapat menghubungi AI. Periksa koneksi dan deployment Edge Function.'
            :'AI tidak dapat memproses transaksi. Coba lagi.'
          throw Error(message)
        }
        if(!data||typeof data!=='object')throw Error('AI belum menghasilkan draft. Coba lagi.')
        return data
      },
      async sync(current,replacement){
        const {data,error}=await client.rpc('fyn_sync_v3',{owner_id:id,changes:current.pending,base_epoch:current.epoch??'initial',base_revision:current.revision??-1,replacement:replacement??null}).abortSignal(AbortSignal.timeout(20000))
        if(error?.code==='PGRST202') throw Error('MIGRATION_REQUIRED')
        if(error?.message==='RESTORE_CONFLICT')throw Error('RESTORE_CONFLICT')
        if(error || !data || typeof data.epoch!=='string'||!Number.isSafeInteger(data.revision)) throw Error('Sinkronisasi gagal.')
        const {epoch,revision,...snapshot}=data
        checkedData(snapshot,true)
        return data
      },
      async logout(){
        const {error}=await client.auth.signOut({scope:'local'})
        if(error) throw error
      }
    }
    return mount(host.current,cloud)
  },[id,session.user.email])
  return <div ref={host}/>
}

function App(){
  const [session,setSession]=useState<Session|null|undefined>(api?undefined:null)
  const [english,setEnglish]=useState(()=>{
    try{return localStorage.getItem('fynmate:language')==='en'}catch{return false}
  })
  useEffect(()=>{
    if(session)return
    document.documentElement.lang=english?'en':'id'
    try{localStorage.setItem('fynmate:language',english?'en':'id');document.documentElement.classList.toggle('dark',localStorage.getItem('fynmate:theme')==='dark')}catch{}
  },[english])
  const [message,setMessage]=useState('')
  useEffect(()=>{
    if(!api) return
    const {data}=api.auth.onAuthStateChange((event,current)=>{
      if(event==='INITIAL_SESSION' && !current && location.search.includes('error')) setMessage('Masuk dibatalkan. Coba lagi.')
      setSession(current)
    })
    return ()=>data.subscription.unsubscribe()
  },[])
  async function login(){
    if(!api) return
    try {
      const {error}=await api.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+'/',queryParams:{prompt:'select_account'}}})
      if(error) throw error
    } catch { setMessage('Tidak dapat terhubung ke Google. Periksa koneksi dan coba lagi.') }
  }
  if(session?.user.app_metadata.provider==='google') return <Workspace key={session.user.id} session={session}/>
  return <main className="welcome">
    <div className="brand"><img src="/logo.svg" alt=""/>fynmate</div>
    <img src="/receipt.svg" className="art" alt=""/>
    <h1>{english?'Welcome!':'Selamat datang!'}</h1>
    <p>{english?'Sign in to save your records and access them on another device.':'Masuk untuk menyimpan catatan keuanganmu dan membukanya di perangkat lain.'}</p>
    {!api?<p role="alert">{english?'Supabase is not configured. See README.':'Supabase belum dikonfigurasi. Lihat README untuk menyiapkan akun Google.'}</p>:
      session===undefined?<p role="status">{english?'Checking account...':'Memeriksa akun...'}</p>:
      <button className="google" onClick={login}>{english?'Continue with Google':'Lanjutkan dengan Google'}</button>}
    {message && <p role="alert">{english?'Unable to sign in. Try again.':message}</p>}
    <button className="plain" onClick={()=>setEnglish(!english)}>{english?'Bahasa Indonesia':'English'}</button>
  </main>
}
createRoot(document.getElementById('root')!).render(<App/>)
if(import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(()=>{
  document.body.insertAdjacentHTML('afterbegin','<p role="alert">Mode luring tidak tersedia.</p>')
})
