import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir} from 'node:fs/promises'

const {chromium}=createRequire(import.meta.url)('playwright')
const browser=await chromium.launch()
await mkdir('qa-output',{recursive:true})
try{
  for(const [width,height] of [[360,800],[390,844],[834,1112],[1440,900]]){
    const context=await browser.newContext({viewport:{width,height},hasTouch:width<1060,locale:'id-ID',timezoneId:'Asia/Jakarta'})
    const page=await context.newPage(),errors=[]
    page.on('pageerror',e=>errors.push(String(e)))
    const find=s=>page.locator(s).first()
    const shot=async name=>{
      await page.waitForTimeout(330)
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`Overflow: ${width} ${name}`)
      await page.screenshot({path:`qa-output/${width}-${name}.png`})
    }
    await page.goto('http://127.0.0.1:4174')
    await find('#magic').waitFor();await shot('home')
    const money=find('#livemoney'),balance=Number(await money.getAttribute('data-balance'))
    const magic=find('#magic');await magic.fill('kopi 25k')
    await find('[data-go=pickWallet]').click();await find('[data-edit=amount]').fill('27000');await shot('receipt')
    await find('[data-go=commit]').click();await find('[data-go=undo]').waitFor();await shot('saved')
    assert.equal(Number(await money.getAttribute('data-balance')),balance-27000)
    await find('[data-go=undo]').click();await find('[data-go=undo]').waitFor({state:'detached'})
    assert.equal(Number(await money.getAttribute('data-balance')),balance)
    await find('[data-go=nextw]').click();assert.match(await find('.bankcard').innerText(),/Jago/)
    await page.emulateMedia({reducedMotion:'reduce'})
    await find('[data-go=settings]').click();await find('[data-go=theme]').click();await page.evaluate(()=>scrollTo(0,0));await shot('dark')
    await find('[data-go=story]').click();await find('[data-go=storynext]').click();await shot('story')
    assert.deepEqual(errors,[]);await context.close();console.log(`${width}: OK`)
  }
}finally{await browser.close()}
