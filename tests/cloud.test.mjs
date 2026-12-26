import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkCloud} from '../tools/check-cloud.mjs'

const config = {VITE_SUPABASE_URL:'https://example.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test'}
test('connection check only reads public Auth settings',async()=>{
  const result=await checkCloud(config, async (url,opts)=>{
    assert.equal(url,'https://example.supabase.co/auth/v1/settings')
    assert.equal(opts.method??'GET','GET')
    assert.equal(opts.redirect,'error')
    assert.deepEqual(opts.headers,{apikey:config.VITE_SUPABASE_PUBLISHABLE_KEY})
    return Response.json({external:{google:true}})
  })
  assert.match(result,/Google provider enabled/)
})
test('invalid configuration, failed request or disabled Google cannot report success',async()=>{
  await assert.rejects(checkCloud({...config,VITE_SUPABASE_PUBLISHABLE_KEY:'not-public'},()=>assert.fail()),/publishable key/)
  await assert.rejects(checkCloud(config,async()=>new Response(null,{status:401})),/rejected/)
  await assert.rejects(checkCloud(config,async()=>Response.json({external:{google:false}})),/Enable Google/)
  await assert.rejects(checkCloud(config,async()=>{throw Error()}),/Cannot reach/)
})
