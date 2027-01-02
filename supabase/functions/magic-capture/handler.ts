import type {CaptureInput,CaptureResult} from './vocabulary.ts'

function validInput(value:unknown):value is CaptureInput{
  if(!value||typeof value!=='object')return false
  const input=value as Partial<CaptureInput>
  return typeof input.text==='string'&&input.text.trim().length>0&&input.text.length<=300&&
    typeof input.day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(input.day)&&
    Array.isArray(input.wallets)&&input.wallets.length>0&&input.wallets.length<=50&&input.wallets.every(name=>typeof name==='string'&&name.length>0&&name.length<=80)&&
    Array.isArray(input.categories)&&input.categories.length>0&&input.categories.length<=100&&input.categories.every(item=>!!item&&typeof item.name==='string'&&item.name.length>0&&item.name.length<=80&&(item.kind==='in'||item.kind==='out'))
}

function validResult(value:unknown,input:CaptureInput):value is CaptureResult{
  if(!value||typeof value!=='object')return false
  const result=value as Partial<CaptureResult>
  if(!['in','out','unsupported'].includes(result.flow??'')||typeof result.name!=='string'||result.name.length>120||
    !Number.isSafeInteger(result.amount)||typeof result.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(result.date)||
    !Number.isInteger(result.walletIndex)||!Number.isInteger(result.categoryIndex))return false
  if(result.flow==='unsupported')return true
  return !!result.name.trim()&&(result.amount as number)>0&&new Date(`${result.date}T00:00:00Z`).toISOString().slice(0,10)===result.date&&
    (result.walletIndex as number)>=0&&(result.walletIndex as number)<input.wallets.length&&
    (result.categoryIndex as number)>=0&&(result.categoryIndex as number)<input.categories.length&&
    input.categories[result.categoryIndex as number].kind===result.flow
}

export async function captureDraft(secret:string,input:CaptureInput,send:typeof fetch){
  const walletIndexes=input.wallets.map((_,index)=>index)
  const categoryIndexes=input.categories.map((_,index)=>index)
  const schema={type:'object',properties:{
    flow:{type:'string',enum:['in','out','unsupported']},name:{type:'string'},amount:{type:'integer',minimum:0},date:{type:'string'},
    walletIndex:{type:'integer',enum:[-1,...walletIndexes]},categoryIndex:{type:'integer',enum:[-1,...categoryIndexes]}
  },required:['flow','name','amount','date','walletIndex','categoryIndex'],additionalProperties:false}
  const response=await send('https://generativelanguage.googleapis.com/v1beta/interactions',{
    method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':secret,'Api-Revision':'2026-05-20'},
    body:JSON.stringify({model:'gemini-3.5-flash-lite',store:false,
      input:`Extract exactly one completed Indonesian rupiah transaction from the user's sentence. Return unsupported for transfers, multiple transactions, ambiguity, or missing amount/wallet/category. Never invent a wallet or category. Keep the item description as name, amount as whole IDR, and resolve relative dates using today ${input.day}. Choose walletIndex from this list: ${JSON.stringify(input.wallets)}. Choose categoryIndex only from the list with matching flow: ${JSON.stringify(input.categories)}. Sentence: ${JSON.stringify(input.text)}`,
      response_format:{type:'text',mime_type:'application/json',schema}}),signal:AbortSignal.timeout(8500),redirect:'error'
  })
  if(!response.ok)throw Error(response.status===429?'quota':'unavailable')
  const result=await response.json()
  if(result.status!=='completed'||!Array.isArray(result.steps))throw Error('incomplete')
  const output=result.steps.filter((s:{type:string})=>s.type==='model_output').at(-1)
  const text=output?.content?.find((part:{type:string})=>part.type==='text')?.text
  if(typeof text!=='string'||text.length>4096)throw Error('missing')
  const draft=JSON.parse(text)
  if(!validResult(draft,input))throw Error('invalid draft')
  return draft
}

export function handler(env:(name:string)=>string|undefined,send:typeof fetch=fetch){
  let blocked=0
  return async(req:Request)=>{
    const origins=(env('FYNMATE_ORIGIN')??'').split(',').map(origin=>origin.trim()).filter(Boolean)
    const origin=req.headers.get('origin')
    if(!origin||!origins.includes(origin))return new Response(null,{status:403})
    const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type',
      'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Expose-Headers':'X-Fynmate-Reason','Cache-Control':'no-store','Vary':'Origin'}
    const reject=(status:number,reason?:string)=>new Response(null,{headers:reason?{...headers,'X-Fynmate-Reason':reason}:headers,status})
    if(req.method==='OPTIONS')return reject(204)
    if(req.method!=='POST')return reject(405)
    const authorization=req.headers.get('authorization')??''
    if(!/^Bearer [^\s]+$/.test(authorization))return reject(401)
    const secret=env('GEMINI_API_KEY'),url=env('SUPABASE_URL')
    if(!secret||!url||env('FYNMATE_FREE_PROJECT')!=='confirmed')return reject(503)
    try{
      const apikey=JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS')||'{}').default||env('SUPABASE_ANON_KEY')
      if(!apikey)return reject(503)
      const auth=await send(url+'/auth/v1/user',{headers:{authorization,apikey},signal:AbortSignal.timeout(3000),redirect:'error'})
      if(!auth.ok)return reject(401)
      const user=await auth.json()
      const allow=(env('FYNMATE_TESTERS')??'').split(',').map(id=>id.trim())
      if(!user.id||user.app_metadata?.provider!=='google'||!allow.includes(user.id))return reject(403)
      if(Date.now()<blocked)return reject(429,'cooldown')
      const body=await req.text()
      if(body.length>8192)return reject(413)
      let input:unknown
      try{input=JSON.parse(body)}catch{return reject(400)}
      if(!validInput(input))return reject(400)
      try{return Response.json(await captureDraft(secret,input,send),{headers})}
      catch(error){blocked=Date.now()+60000;throw error}
    }catch(e){return e instanceof Error&&e.message==='quota'?reject(429,'quota'):reject(503)}
  }
}
