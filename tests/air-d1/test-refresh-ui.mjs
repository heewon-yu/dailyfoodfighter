import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { MockD1 } from './fake-d1.mjs';
import { routeMonthFreshness, kstDate } from '../../functions/_lib/air-refresh-freshness.js';
import { onRequestPost } from '../../functions/api/air/refresh-request.js';

const scope={origin:'ICN',destination:'JFK',month:'2027-02'};
/* 고정 시각 — 2026-11-30 12:00 KST */
const noon=Date.parse('2026-11-30T03:00:00Z');
const sameDayEarly=new Date(Date.parse('2026-11-29T16:30:00Z')).toISOString(); /* KST 11-30 01:30 = 10시간 30분 전 */
const old=new Date(noon-3*86400000).toISOString();
const db=new MockD1();
db.exec(fs.readFileSync(new URL('../../functions/api/air/schema.sql',import.meta.url),'utf8'));
db.db.prepare(`INSERT INTO air_award_dates(origin,destination,departure_date,month,cabin,status,collected_at,updated_at) VALUES(?,?,?,?,?,?,?,?)`)
 .run('ICN','JFK','2027-02-01','2027-02','business','unknown',old,old);
db.db.prepare(`INSERT INTO air_refresh_queue(origin,destination,month,status,requested_at,finished_at,note) VALUES(?,?,?,?,?,?,?)`)
 .run('ICN','JFK','2027-02','done',sameDayEarly,sameDayEarly,'upserted=0 skipped=1 failed=0');
/* 12시간 이내면 날짜 경계와 무관하게 재사용한다 */
let fresh=await routeMonthFreshness(db,'KE_SKYPASS','ICN','JFK','2027-02',noon);
assert.equal(fresh.fresh,true,'a collection 10.5 hours earlier remains fresh inside the rolling 12h window');
assert.equal(fresh.collected_at,sameDayEarly);
assert.equal(fresh.fresh_policy,'rolling_12h');
assert.equal(fresh.fresh_date,'2026-11-30');
assert.equal(fresh.today,'2026-11-30');
assert.equal(kstDate('2026-11-30T14:59:00Z'),'2026-11-30','UTC 14:59 is still 11-30 in KST');
assert.equal(kstDate('2026-11-30T15:00:00Z'),'2026-12-01','UTC 15:00 is 12-01 00:00 KST');

/* KST 자정을 넘어도 12시간 이내면 신선하다 */
db.db.prepare(`INSERT INTO air_refresh_queue(origin,destination,month,status,requested_at,finished_at,note) VALUES(?,?,?,?,?,?,?)`)
 .run('ICN','NRT','2027-03','done','2026-11-30T14:59:00Z','2026-11-30T14:59:00Z','upserted=1');
assert.equal((await routeMonthFreshness(db,'KE_SKYPASS','ICN','NRT','2027-03',noon)).fresh,true,'23:59 KST is still today');
assert.equal((await routeMonthFreshness(db,'KE_SKYPASS','ICN','NRT','2027-03',Date.parse('2026-11-30T15:00:00Z'))).fresh,true,'one minute later, after KST midnight, remains fresh');
assert.equal((await routeMonthFreshness(db,'KE_SKYPASS','ICN','JFK','2027-04',noon)).fresh,false,'month scopes remain isolated');

/* 실제 시각 기준: 당일(KST) 이미 조회된 노선-월은 POST 해도 큐에 넣지 않는다 */
const now=new Date();
const todayKst=kstDate(now.getTime());
const todayStamp=new Date(Math.max(Date.parse(`${todayKst}T00:00:00+09:00`),now.getTime()-60000)).toISOString();
db.db.prepare(`INSERT INTO air_award_dates(origin,destination,departure_date,month,cabin,status,collected_at,updated_at) VALUES(?,?,?,?,?,?,?,?)`)
 .run('ICN','JFK','2027-05-01','2027-05','business','unknown',todayStamp,todayStamp);
const todayScope={origin:'ICN',destination:'JFK',month:'2027-05'};
const before=db.db.prepare('SELECT COUNT(*) AS n FROM air_refresh_queue').get().n;
for(let i=0;i<2;i++){
 const response=await onRequestPost({request:new Request('https://example.test/api/air/refresh-request',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(todayScope)}),env:{AIR_DB:db}});
 const payload=await response.json();
 assert.equal(payload.status,'fresh_enough');
 assert.equal(payload.fresh.fresh,true);
 assert.equal(payload.fresh.fresh_policy,'rolling_12h');
 assert.equal(payload.fresh_hours,null,'hour window is retired');
 assert.equal(payload.queue.daily_limit,null,'daily cap is retired');
 assert.deepEqual(payload.queue.requester_limit,{per_10m:2,per_24h:10},'requester limit is published');
}
assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM air_refresh_queue').get().n,before,'today-fresh searches create zero new queue rows');
assert.equal(db.db.prepare(`SELECT collected_at FROM air_award_dates WHERE month='2027-05'`).get().collected_at,todayStamp,'freshness does not rewrite unchanged seat rows');

/* 조회 없이 신선도만 보고 건너뛴 기록(skipped_fresh)은 신선도를 연장하지 않는다 */
db.db.prepare(`INSERT INTO air_refresh_queue(origin,destination,month,status,requested_at,finished_at,note) VALUES(?,?,?,?,?,?,?)`)
 .run('ICN','JFK','2027-05','done',todayStamp,todayStamp,'skipped_fresh collected_at='+todayStamp);
assert.equal((await routeMonthFreshness(db,'KE_SKYPASS','ICN','JFK','2027-05',Date.now())).fresh,true,'the seat row itself is still today');
const realtimeOld=new Date(Date.now()-3*86400000).toISOString();
db.db.prepare(`UPDATE air_award_dates SET collected_at=? WHERE month='2027-05'`).run(realtimeOld);
assert.equal((await routeMonthFreshness(db,'KE_SKYPASS','ICN','JFK','2027-05',Date.now())).fresh,false,'a no-query freshness skip must not extend freshness');

const code=fs.readFileSync(new URL('../../air/assets/app.js',import.meta.url),'utf8');
function browser(reply, storage=new Map()){
 const calls=[],timers=[];
 const node=tag=>({nodeType:1,tagName:tag.toUpperCase(),dataset:{},children:[],setAttribute(){},addEventListener(){},append(c){this.children.push(c);}});
 const box={console,Date,Intl,Response,URL,URLSearchParams,
   localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,String(v))},
   document:{readyState:'loading',addEventListener(){},createElement:node,createTextNode:text=>({nodeType:3,textContent:text})},
   location:{origin:'https://example.test',href:'https://example.test/air/',search:'',reload(){box.reloads++;}},reloads:0,
   setInterval:fn=>{timers.push(fn);return timers.length;},clearInterval(){},
   fetch:async(url,init={})=>{calls.push({url,method:init.method||'GET',body:init.body,headers:init.headers||{}});return reply(url,init);}};
 box.window=box;vm.runInNewContext(code,box);
 return {Air:box.Air,calls,timers,box,storage};
}
const response=(payload,status=200)=>new Response(JSON.stringify(payload),{status,headers:{'Content-Type':'application/json'}});
const row=stamp=>({...scope,collectedAt:stamp});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
{
 const b=browser(()=>{throw new Error('fresh view must perform no refresh HTTP');});
 const bar=b.Air.refreshBar({...scope,rows:[row(todayStamp)]});
 b.Air.refreshBar({...scope,rows:[row(todayStamp)]});await tick();
 assert.equal(b.calls.length,0);assert.equal(bar.children.length,2,'status only: no manual button');
 assert.match(bar.children[1].textContent,/12시간 내 조회 완료/,'rolling-12h collection is shown as an already-updated result');
 assert.doesNotMatch(bar.children[1].textContent,/(^|[^0-9])2시간/);
}
{
 const b=browser(()=>response({ok:true,status:'queued',item:{id:7,status:'pending'},fresh:{fresh:false}}));
 const first=b.Air.refreshBar({...scope,rows:[row(old)]});
 const second=b.Air.refreshBar({...scope,rows:[row(old)]});await tick();
 assert.equal(b.calls.filter(c=>c.method==='POST').length,1,'search/calendar duplicate renders enqueue once');
 assert.deepEqual(JSON.parse(b.calls[0].body),scope,'request identifies full route-month, never a departure day');
 assert.match(first.children[1].textContent,/조회 요청이 접수됐어요/);
 assert.equal(first.children.length,2);assert.equal(second.children.length,2);
}
{
 const storage=new Map();
 const b=browser(()=>response({ok:true,status:'fresh_enough',item:null,fresh:{fresh:true,collected_at:todayStamp}}),storage);
 b.Air.refreshBar({...scope,rows:[row(old)]});await tick();assert.equal(b.calls.length,1);
 const next=browser(()=>{throw new Error('completed observation must be reused');},storage);
 next.Air.refreshBar({...scope,rows:[row(old)]});await tick();assert.equal(next.calls.length,0);
}
{
 const b=browser(()=>response({ok:false,error:'queue_unavailable',detail:'D1_ERROR: daily row read limit'},500));
 const bar=b.Air.refreshBar({...scope,rows:[row(old)]});await tick();
 b.Air.refreshBar({...scope,month:'2027-03',rows:[]});await tick();
 assert.equal(b.calls.length,1,'known quota pause prevents repeated requests');
 assert.match(bar.children[1].textContent,/자동 갱신이 지연되어 이전 조회 정보를 표시합니다/);
 assert.doesNotMatch(bar.children[1].textContent,/대기 중/,'a failed request is never displayed as accepted');
}
{
 const b=browser((url,init)=>response(init.method==='POST'?{ok:true,status:'queued',item:{id:8,status:'pending'}}:
   {ok:true,status:'done',item:{id:8,status:'done',finished_at:todayStamp},fresh:{fresh:true,collected_at:todayStamp}}));
 b.Air.refreshBar({...scope,rows:[row(old)]});await tick();await b.timers[0]();
 assert.equal(b.box.reloads,1,'completed month automatically updates the displayed results');
}
{
 const checked = new Date(Date.now()-3600000).toISOString();
 const b=browser((url,init)=>response(init.method==='POST'?{ok:true,status:'queued'}:
   {ok:true,status:'done',item:{finished_at:new Date().toISOString()},fresh:{fresh:true,collected_at:checked}}));
 b.Air.refreshBar({...scope,rows:[row(old)]});await tick();await b.timers[0]();
 assert.equal(Number(b.storage.get('air-checked:'+scope.origin+'-'+scope.destination+'-'+scope.month)),Date.parse(checked));
}
/* 429 방문자 레이트 리밋: 자연스러운 안내 문구를 띄우고, 같은 방문자의 자동 요청을 창이 끝날 때까지 멈춘다 */
{
 const storage=new Map();
 const limited=()=>response({ok:false,status:'rate_limited',error:'requester_rate_limited',limit_window:'10m',
   retry_after_seconds:600,limits:{per_10m:2,per_24h:10}},429);
 const b=browser(limited,storage);
 const bar=b.Air.refreshBar({...scope,rows:[row(old)]});await tick();
 assert.equal(b.calls.filter(c=>c.method==='POST').length,1);
 assert.equal(bar.dataset.state,'limited');
 assert.match(bar.children[1].textContent,/잠시 후 다시 요청해 주세요 \(10분 2건 · 하루 10건 제한\)/);
 assert.doesNotMatch(bar.children[1].textContent,/대기 중/,'a limited request is never displayed as accepted');
 const other={origin:'ICN',destination:'NRT',month:'2027-03'};
 const second=b.Air.refreshBar({...other,rows:[{...other,collectedAt:old}]});await tick();
 assert.equal(b.calls.filter(c=>c.method==='POST').length,1,'the visitor pause stops further automatic requests');
 assert.match(second.children[1].textContent,/잠시 후 다시 요청해 주세요/);
 const next=browser(()=>{throw new Error('a limited visitor must not ask again inside the window');},storage);
 next.Air.refreshBar({...scope,rows:[row(old)]});await tick();
 assert.equal(next.calls.length,0,'the pause survives a reload through localStorage');
}

/* 관리자 토큰은 브라우저에 저장하지 않는다(2026-12-15 리뷰 반영) —
   localStorage 에 남은 예전 토큰이 있어도 요청 헤더로 보내지 않고, app.js 는 그 키를 읽지 않는다. */
{
 const storage=new Map([['air-admin-token','admin-token-value'],['milemap_admin_token','other-token-value']]);
 const b=browser(()=>response({ok:true,status:'queued',item:{id:9,status:'pending'},fresh:{fresh:false}}),storage);
 b.Air.refreshBar({...scope,rows:[row(old)]});await tick();
 assert.equal(b.calls.length,1);
 assert.equal(b.calls[0].headers['x-air-admin-token'],undefined,'browser requests carry no admin token header');
 assert.equal(b.calls[0].headers.Authorization,undefined,'browser requests carry no Authorization header');
 assert.doesNotMatch(code,/refreshAdminToken|ADMIN_TOKEN_KEYS/,'the storage token helpers are gone');
 assert.doesNotMatch(code,/localStorage[^\n]*admin/i,'app.js never reads an admin token from storage');
 assert.doesNotMatch(code,/headers\[\s*["']x-air-admin-token/i,'app.js never sets the admin token header');
}

{
 const b=browser(()=>new Response('busy',{status:429,headers:{'Retry-After':'3600'}}));
 const start=Date.now();
 b.Air.refreshBar({...scope,rows:[]});await tick();
 assert.ok(Number(b.storage.get('air-refresh-rate-limited-until')) >= start+3600000);
}
{
 const b=browser(()=>response({ok:true,status:'queued'}));
 b.Air.refreshBar({...scope,rows:[]});await tick();
 b.storage.set('air-refresh-rate-limited-until',String(Date.now()+60000));
 const accepted=b.Air.refreshBar({...scope,rows:[]});
 assert.equal(accepted.dataset.state,'queued');
 assert.equal(b.timers.length,2,'reopened request resumes polling during POST cooldown');
}

console.log('PASS: rolling 12h freshness, KST display boundary, fresh enqueue block, full-month enqueue, duplicate prevention, no buttons, quota state, 429 rate-limit notice, no browser admin token');