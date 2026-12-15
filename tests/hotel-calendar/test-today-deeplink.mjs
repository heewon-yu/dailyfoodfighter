import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.TEST_BROWSER});
try{
 for (const width of [1440,390]) {
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',isMobile:width===390,hasTouch:width===390});
  const page=await context.newPage();
  let todayLoads=0;
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin!=='http://dff.test')return route.abort();
   if(u.pathname==='/api/hotel/today'){
    todayLoads++;
    const date=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
    return route.fulfill({json:{ok:true,date,items:[]}});
   }
   if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,rows:[],data:[]}});
   const p=decodeURIComponent(u.pathname);
   const absolute=resolve(process.cwd(),'.'+(p.endsWith('/')?p+'index.html':p));
   if(!absolute.startsWith(process.cwd()+'/'))return route.abort();
   try{if((await stat(absolute)).isFile())return route.fulfill({path:absolute});}catch{}
   return route.fulfill({status:404,body:''});
  });
  await page.goto('http://dff.test/hotel/#today',{waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:'최근 12시간 조회 결과',exact:true}).waitFor({timeout:12000});
  assert.equal(await page.locator('#tab-today').getAttribute('aria-selected'),'true');
  assert.equal(todayLoads,1,'direct today link loads results once');
  await page.goto('http://dff.test/hotel/');
  assert.equal(await page.locator('#tab-points').getAttribute('aria-selected'),'true');
  await page.locator('.queue-notice-copy a').click();
  await page.waitForURL('**/hotel/#hotel-today-results');
  await page.getByRole('heading',{name:'최근 12시간 조회 결과',exact:true}).waitFor({timeout:12000});
  assert.equal(await page.locator('#tab-today').getAttribute('aria-selected'),'true');
  assert.equal(await page.locator('#panel-points').isVisible(),false);
  assert.equal(todayLoads,2,'clicking the notice starts exactly one load');
  await page.waitForFunction(()=>{
   const box=document.querySelector('#hotel-today-results').getBoundingClientRect();
   return box.top >= -5 && box.top < innerHeight;
  },{},{timeout:5000});
  await page.goBack();
  await page.locator('#panel-points').waitFor({state:'visible'});
  assert.equal(await page.locator('#tab-points').getAttribute('aria-selected'),'true');
  assert.equal(todayLoads,2,'going back does not start any extra today fetch');
  await page.goto('http://dff.test/hotel/');
  await page.goto('http://dff.test/hotel/#hotel-today-results');
  await page.getByRole('heading',{name:'최근 12시간 조회 결과',exact:true}).waitFor({timeout:12000});
  assert.equal(todayLoads,3,'deep results link loads once');
  console.log(width,'direct links, notice click, viewport, back navigation and load counts: PASS');
  await context.close();
 }
}finally{await browser.close();}
