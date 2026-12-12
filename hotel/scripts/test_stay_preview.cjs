"use strict";
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const file=path.join(__dirname,"../assets/hotel-stay-v31.js");
const original=fs.readFileSync(file,"utf8");
const entry=original.lastIndexOf('  if (document.readyState === "loading")');
assert(entry>0);
const ready=[];
const place={innerHTML:""};
const root={querySelector:()=>({querySelector:()=>place})};
let queries=[],queue=[],polls=[],reloads=[];
let requestStatus="pending";
const context={document:{querySelector:s=>s.endsWith("-cards")?root:null},
  HotelApi:{pad:n=>String(n).padStart(2,"0"),loadCalendar:async p=>{
      queries.push(p.month);
      if (p.refreshKey) reloads.push(p.refreshKey);
      return fixtures[p.month];
    },
    calendarStatus:async p=>{polls.push([p.month,p.requestId]);return {status:requestStatus,item:{id:42}};},
    requestCalendar:async p=>{queue.push(p.month);return {status:"queued",item:{id:42}};}
  },Promise,Date,Set,Number,Math,Array,Object};
vm.createContext(context);
vm.runInContext(original.slice(0,entry)+'globalThis.checks={stayDates,stayRows,stayRowsHtml,initialStayRows,syncStayHotel,D1SYNC,state};})();',context);
const {stayDates,stayRows,stayRowsHtml,initialStayRows,syncStayHotel,D1SYNC,state}=context.checks;
const array=x=>JSON.parse(JSON.stringify(x));
assert.deepEqual(array(stayDates("2028-02-28","2028-03-02")),["2028-02-28","2028-02-29","2028-03-01"]);
assert.equal(stayDates("2027-06-01","2027-08-01").length,31);
const dates=stayDates("2027-06-25","2027-06-28");
const data={
 "2027-06-25":{rewardType:"premium",points:172000},
 "2027-06-26":{rewardType:"premium",points:245000},
 "2027-06-27":{rewardType:"standard",points:46000},
 "2027-06-28":{rewardType:"standard",points:1}
};
const output=stayRowsHtml(stayRows(dates,{"2027-06":{fresh:true,days:data}}),3);
assert.match(output,/6\.25.*프리미엄만.*172,000P/);
assert.match(output,/6\.26.*프리미엄만.*245,000P/);
assert.match(output,/6\.27.*스탠다드 객실.*46,000P/);
assert.doesNotMatch(output,/data-night="2027-06-28"|463,000|숙박권 가능/);
assert.match(output,/6\.25 → 6\/26.*6\.26 → 6\/27.*6\.27 → 6\/28/);
Object.assign(state.points,{checkIn:"2027-06-25",checkOut:"2027-06-28"});
const loading = initialStayRows("points");
assert.equal((loading.match(/data-night=/g)||[]).length,3);
assert.match(loading,/6\.27 → 6\/28.*확인 중/);
assert.match(output,/현금가 미표시.*전체 요금은 힐튼 공식 조회/);
const reward=stayRowsHtml(stayRows(dates,{"2027-06":{fresh:true,days:data}}),3,"weekend");
assert.equal((reward.match(/숙박권 사용 불가/g)||[]).length,2);
assert.match(reward,/스탠다드 객실.*숙박권 사용 가능/);
assert.doesNotMatch(reward,/172,000P|현금가/);
for (const size of ["1", "2", "3", "4"]) {
  const html = stayRowsHtml(stayRows(dates,{"2027-06":{fresh:true,days:data}}),3,"weekend",size);
  assert.equal((html.match(/숙박권 사용 불가/g)||[]).length,2);
  assert.match(html,/스탠다드 객실 2인 기준/);
  if (+size <= 2) assert.match(html,/숙박권 사용 가능/);
  else {
    assert.match(html,/인원 조건 확인/);
    assert.doesNotMatch(html,/숙박권 사용 가능/);
  }
}
const staleReward=stayRowsHtml(stayRows(dates,{"2027-06":{fresh:false,days:data}}),3,"weekend");
assert.equal((staleReward.match(/숙박권 사용 미확인/g)||[]).length,3);
const missing=stayRowsHtml(stayRows(dates,{"2027-06":{fresh:true,days:{}}}),3);
assert.match(missing,/달력에 미표시/);
assert.doesNotMatch(missing,/매진/);
const fixtures={"2027-06":{freshness:{fresh:true},days:[{date:"2027-06-30",rewardType:"standard",points:46000,cashKrw:200000}]},
"2027-07":{freshness:{fresh:false},days:[{date:"2027-07-01",rewardType:"premium",points:98000}]}};
Object.assign(D1SYNC,{ctx:"points",token:1,adults:"2",month:"2027-06",checkIn:"2027-06-30",checkOut:"2027-07-02",
 dates:stayDates("2027-06-30","2027-07-02"),months:["2027-06","2027-07"],item:{MFMCSCI:{months:{}}}});
(async()=>{await syncStayHotel("MFMCSCI",1);await syncStayHotel("MFMCSCI",1);
assert.deepEqual(queries,["2027-06","2027-07"]);
assert.deepEqual(queue,["2027-07"]);
assert.deepEqual(polls,[["2027-07",42]]);
requestStatus = "processing";
await syncStayHotel("MFMCSCI",1);
assert.equal(queries.length,2,"processing does not fetch another calendar");
assert.match(place.innerHTML,/6\.30.*스탠다드 객실.*46,000P.*₩200,000/);
assert.match(place.innerHTML,/7\.1.*프리미엄만.*이전 조회.*98,000P/);
requestStatus = "done";
fixtures["2027-07"].freshness.fresh = true;
await syncStayHotel("MFMCSCI",1);
await syncStayHotel("MFMCSCI",1);
assert.deepEqual(queries,["2027-06","2027-07","2027-07"]);
assert.deepEqual(reloads,[42]);
assert.deepEqual(queue,["2027-07"]);
assert.doesNotMatch(place.innerHTML,/이전 조회/);
console.log("PASS: cross-month dates retained while queued; only state is polled; completed calendar reloads exactly once");})()
.catch(err=>{console.error(err);process.exitCode=1;});