import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { MockD1 } from './fake-d1.mjs';
import { routeMonthFreshness } from '../../functions/_lib/air-refresh-freshness.js';
import { onRequestPost } from '../../functions/api/air/refresh-request.js';

const scope={origin:'ICN',destination:'JFK',month:'2027-02'};
const now=Date.now(), checked=new Date(now-1800000).toISOString(), old=new Date(now-3*86400000).toISOString();
const db=new MockD1();
db.exec(fs.readFileSync(new URL('../../functions/api/air/schema.sql',import.meta.url),'utf8'));
db.db.prepare(`INSERT INTO air_award_dates(origin,destination,departure_date,month,cabin,status,collected_at,updated_at) VALUES(?,?,?,?,?,?,?,?)`)
 .run('ICN','JFK','2027-02-01','2027-02','business','unknown',old,old);
db.db.prepare(`INSERT INTO air_refresh_queue(origin,destination,month,status,requested_at,finished_at,note) VALUES(?,?,?,?,?,?,?)`)
 .run('ICN','JFK','2027-02','done',checked,checked,'upserted=0 skipped=1 failed=0');
let fresh=await routeMonthFreshness(db,'KE_SKYPASS','ICN','JFK','2027-02',now);
assert.equal(fresh.fresh,true,'unchanged content still counts as a real completed collection');
assert.equal(fresh.collected_at,checked);
assert.equal((await routeMonthFreshness(db,'KE_SKYPASS','ICN','JFK','2027-02',Date.parse(checked)+7200001)).fresh,false,'two hours + 1ms is stale');
assert.equal((await routeMonthFreshness(db,'KE_SKYPASS','ICN','JFK','2027-03',now)).fresh,false,'month scopes remain isolated');
for(let i=0;i<2;i++){
 const response=await onRequestPost({request:new Request('https://example.test/api/air/refresh-request',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(scope)}),env:{AIR_DB:db}});
 assert.equal((await response.json()).status,'fresh_enough');
}
assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM air_refresh_queue').get().n,1,'fresh searches create zero new queue rows');
assert.equal(db.db.prepare('SELECT collected_at FROM air_award_dates').get().collected_at,old,'freshness does not rewrite unchanged seat rows');
db.db.prepare('UPDATE air_refresh_queue SET note=?').run('skipped_fresh collected_at='+checked);
assert.equal((await routeMonthFreshness(db,'KE_SKYPASS','ICN','JFK','2027-02',now)).fresh,false,'a no-query freshness skip must not extend freshness');

const code=fs.readFileSync(new URL('../../air/assets/app.js',import.meta.url),'utf8');
function browser(reply, storage=new Map()){
 const calls=[],timers=[];
 const node=tag=>({nodeType:1,tagName:tag.toUpperCase(),dataset:{},children:[],setAttribute(){},addEventListener(){},append(c){this.children.push(c);}});
 const box={console,Date,Intl,Response,URL,URLSearchParams,
   localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,String(v))},
   document:{readyState:'loading',addEventListener(){},createElement:node,createTextNode:text=>({nodeType:3,textContent:text})},
   location:{origin:'https://example.test',href:'https://example.test/air/',search:'',reload(){box.reloads++;}},reloads:0,
   setInterval:fn=>{timers.push(fn);return timers.length;},clearInterval(){},
   fetch:async(url,init={})=>{calls.push({url,method:init.method||'GET',body:init.body});return reply(url,init);}};
 box.window=box;vm.runInNewContext(code,box);
 return {Air:box.Air,calls,timers,box,storage};
}
const response=(payload,status=200)=>new Response(JSON.stringify(payload),{status,headers:{'Content-Type':'application/json'}});
const row=stamp=>({...scope,collectedAt:stamp});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
{
 const b=browser(()=>{throw new Error('fresh view must perform no refresh HTTP');});
 const bar=b.Air.refreshBar({...scope,rows:[row(checked)]});
 b.Air.refreshBar({...scope,rows:[row(checked)]});await tick();
 assert.equal(b.calls.length,0);assert.equal(bar.children.length,2,'status only: no manual button');
 assert.match(bar.children[1].textContent,/최근 2시간/);
}
{
 const b=browser(()=>response({ok:true,status:'queued',item:{id:7,status:'pending'},fresh:{fresh:false}}));
 const first=b.Air.refreshBar({...scope,rows:[row(old)]});
 const second=b.Air.refreshBar({...scope,rows:[row(old)]});await tick();
 assert.equal(b.calls.filter(c=>c.method==='POST').length,1,'search/calendar duplicate renders enqueue once');
 assert.deepEqual(JSON.parse(b.calls[0].body),scope,'request identifies full route-month, never a departure day');
 assert.match(first.children[1].textContent,/最新|최신 좌석 확인 대기 중/);
 assert.equal(first.children.length,2);assert.equal(second.children.length,2);
}
{
 const storage=new Map();
 const b=browser(()=>response({ok:true,status:'fresh_enough',item:null,fresh:{fresh:true,collected_at:checked}}),storage);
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
   {ok:true,status:'done',item:{id:8,status:'done',finished_at:checked},fresh:{fresh:true,collected_at:checked}}));
 b.Air.refreshBar({...scope,rows:[row(old)]});await tick();await b.timers[0]();
 assert.equal(b.box.reloads,1,'completed month automatically updates the displayed results');
}
console.log('PASS: real SQLite freshness, 2-hour boundary, full-month enqueue, duplicate prevention, no buttons, quota state and automatic display update');
