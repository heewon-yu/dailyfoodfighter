"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {chromium}=require("playwright");
const root=path.resolve(__dirname,".."), origin="https://dff-offline.test";
(async()=>{
 const browser=await chromium.launch({args:["--no-sandbox"]});
 try {
  for(const width of [390,1280]){
   const context=await browser.newContext({viewport:{width,height:860},serviceWorkers:"block"});
   const page=await context.newPage(); const calls=[]; let online=false;
   await page.clock.setFixedTime(new Date("2026-12-24T03:00:00Z"));
   await context.route("**/*",r=>{
    const url=new URL(r.request().url()); if(url.origin!==origin)return r.abort();
    if(url.pathname==="/fixture.html")return r.fulfill({contentType:"text/html",body:'<html><body><div id="air-updated"></div><script src="/air/assets/app.js"></script><script src="/hotel/assets/hotel-api.js"></script></body></html>'});
    if(url.pathname.startsWith("/api/")){
     calls.push(url.pathname);
     if(!online)return r.fulfill({status:503,json:{ok:false,error:"d1_daily_quota"}});
     if(url.pathname.endsWith("/calendar"))return r.fulfill({json:{ok:true,hotelCode:"HAMSHCI",month:"2027-01",adults:2,days:[],freshness:{fresh:true}}});
     return r.fulfill({json:{ok:true}});
    }
    let f=path.join(root,url.pathname);
    if(url.pathname.endsWith("/")) f=path.join(f,"index.html");
    return fs.existsSync(f)&&fs.statSync(f).isFile()?r.fulfill({path:f}):r.fulfill({status:404});
   });
   await page.goto(origin+"/fixture.html");
   await page.waitForFunction(()=>Number(localStorage.getItem("dff-d1-quota-until"))>Date.now());
   const result=await page.evaluate(async()=>{
    const failed=await Air.fetchJson("/api/air/manifest").then(()=>false,()=>true);
    const skipped=await Air.fetchJson("/api/air/manifest").then(()=>false,()=>true);
    const rows=await Air.loadRows({route:{origin:"ICN",destination:"LAX"},month:"2027-01"});
    const backup=await HotelApi.loadCalendar({hotelCode:"HAMSHCI",month:"2027-01",adults:2});
    const noScope=await HotelApi.loadCalendar({hotelCode:"HAMSHCI",month:"2027-01",adults:8}).then(()=>false,()=>true);
    const noPost=await HotelApi.requestCalendar({hotelCode:"HAMSHCI",month:"2027-01",adults:2}).then(()=>false,()=>true);
    return {failed,skipped,airRows:rows.rows.length,backup,noScope,noPost};
   });
   assert.ok(result.failed&&result.skipped&&result.noScope&&result.noPost);
   assert.ok(result.airRows>0);
   assert.equal(result.backup.source,"static-backup");
   assert.equal(result.backup.freshness.fresh,false);
   assert.ok(result.backup.days.length>0);
   assert.deepEqual(calls,["/api/air/manifest"],"shared confirmed quota skips all repeated D1 reads/writes");
   // Exercise the actual hotel user-facing search and monthly calendar.
   await page.addInitScript(()=>{localStorage.setItem("hotel-guide-popup-dismissed","2026-12-24")});
   await page.goto(origin+"/hotel/");
   await page.locator('#p-city option[value="Tokyo"], #p-city option[value="Seoul"]').first().waitFor({state:"attached"});
   await page.locator("#p-region").selectOption("");
   await page.locator('#p-city option[value="Hamburg"]').waitFor({state:"attached"});
   await page.locator("#p-city").selectOption("Hamburg");
   await page.locator("#p-checkin").fill("2027-01-15");
   await page.locator("#p-checkout").fill("2027-01-16");
   await page.locator("#p-adults").selectOption("2");
   await page.locator("#form-points button").click();
   await page.locator('button[data-cal="HAMSHCI"]').first().click();
   await page.locator("#hcal-status").filter({hasText:"마지막 조회 결과"}).waitFor();
   assert.ok(await page.locator("#hcal-grid [data-hcal-day][data-reward=standard]").count()>0);
   assert.equal(await page.locator("[data-hcal-refresh]").isDisabled(),true);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   assert.deepEqual(calls,["/api/air/manifest"]);
   online=true; await page.clock.setFixedTime(new Date("2026-12-25T00:00:01Z"));
   const live=await page.evaluate(()=>HotelApi.loadCalendar({hotelCode:"HAMSHCI",month:"2027-01",adults:2}));
   assert.equal(live.freshness.fresh,true);
   assert.equal(calls.at(-1),"/api/hotel/calendar");
   await context.close();
   console.log(width+"px: D1 quota, static scope backup, no repeated API, uncollected scope, reset recovery PASS");
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
