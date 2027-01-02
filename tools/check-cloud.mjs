import {readFileSync} from 'node:fs'
import {parseEnv} from 'node:util'
import {pathToFileURL} from 'node:url'

// Public Auth settings only. No sessions, user records or financial data.
export async function checkCloud(config, request = fetch) {
  const {VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key} = config
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url ?? '') ||
      !/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key ?? '') || key.includes('REPLACE_ME')) {
    throw Error('Check the project URL and publishable key in .env.local.')
  }
  let response
  try {
    response = await request(`${url}/auth/v1/settings`, {
      headers: {apikey:key}, redirect:'error', signal:AbortSignal.timeout(12000)
    })
  } catch {
    throw Error('Cannot reach Supabase. Check the internet connection and project URL.')
  }
  if (response.status === 401) throw Error('Supabase rejected the key. Check that it belongs to this project.')
  if (!response.ok) throw Error(`Auth settings unavailable (HTTP ${response.status}). Check the project status.`)
  const settings = await response.json().catch(()=>null)
  if (settings?.external?.google === false) throw Error('Enable Google in Supabase Authentication and save the change.')
  if (settings?.external?.google !== true) throw Error('Google provider status could not be confirmed.')
  return 'Supabase reachable. Google provider enabled. Sign in from the app to test sync.'
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const env = parseEnv(readFileSync(new URL('../.env.local',import.meta.url),'utf8'))
    console.log(await checkCloud(env))
  } catch (error) {
    console.error(error.code === 'ENOENT' ? 'Missing .env.local. Extract the entire Fynmate ZIP.' : error.message)
    process.exitCode = 1
  }
}
