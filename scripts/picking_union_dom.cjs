/* Browser script boot and UI event checks without a renderer. */
const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const html = fs.readFileSync("card/picking/index.html", "utf8");
const data = JSON.parse(fs.readFileSync("card/picking/picking-data.json"));
const byId = new Map();
function element(id, category) {
  let handlers = Object.create(null);
  return {id, value:"", hidden:false, textContent:"", innerHTML:"",
    addEventListener(k,f){ (handlers[k] ||= []).push(f); },
    getAttribute(k){return k==="data-cat" ? category ?? null : null;},
    setAttribute(){}, fire(k){ (handlers[k]||[]).forEach(f=>f({target:this,preventDefault(){}})); }};
}
for (const [,id] of html.matchAll(/\bid="([^"]+)"/g)) byId.set(id,element(id));
const spend = [...html.matchAll(/data-cat="([^"]+)"/g)].map(m=>element("",m[1]));
const prev = element("");
const fuel = {...element(""), getAttribute(k){return k==="data-tx-group"?"fuel":null;}};
const panel = {getAttribute(){return "shinhan-deep-oil";},querySelector(){return prev;},querySelectorAll(sel){return sel==="[data-tx-group]"?[fuel]:[];}};
const naverOnline = {...element(""), getAttribute(k){return k==="data-tx-group"?"naverOnline":null;}};
const naverPanel = {getAttribute(){return "shinhan-naver-linefriends";},querySelector(){return null;},querySelectorAll(sel){return sel==="[data-tx-group]"?[naverOnline]:[];}};
const document = {getElementById(id){return byId.get(id)||null;},querySelectorAll(sel){
  if (sel === "[data-tx-card]") return [panel, naverPanel];
  if (sel === "input[data-qualified]" || sel.includes("data-tx-")) return [];
  assert.equal(sel,"input[data-cat]");return spend;
}};
const allowed = "/card/picking/picking-data.json";
async function fetch(url) { assert.equal(url,allowed); return {ok:true,json:async ()=>data}; }
const script = fs.readFileSync("card/assets/picking.js","utf8");
(async () => {
  await vm.runInNewContext(script,{document,fetch});
  await new Promise(resolve=>setImmediate(resolve));
  byId.get("mtab-top5").fire("click");
  byId.get("pick-preset").fire("click");
  const result = byId.get("pick-live").innerHTML;
  const cards = s=>[...s.matchAll(/<div class="pick-sheet__title"><h3>(.*?)<\/h3>/g)].map(x=>x[1]);
  const rate = s=>[...s.matchAll(/<div class="pick-sheet__rate"><b>(.*?)<\/b>/g)].map(x=>x[1]);
  assert.deepEqual(cards(result),cards(html));
  assert.deepEqual(rate(result),rate(html));
  assert.equal(cards(result).length, 5);
  assert.equal(byId.get("pick-static").hidden,true);
  assert.match(html,/<footer[^>]*>[^<]*(?:(?!<\/footer>).)*<a href="\/editorial-policy\/">검증 기준<\/a>/s);
  spend.forEach(e=>e.value="");
  byId.get("pick-calc").fire("click");
  assert.match(byId.get("pick-live").innerHTML,/월 소비금액을 입력/);
  assert.equal(byId.get("pick-catalog").hidden,false);
  assert.match(byId.get("pick-live").innerHTML,/신한카드 Deep Oil · 상세 입력 필요/);
  spend.find(x=>x.getAttribute("data-cat")==="fuel").value="200000";
  prev.value="400000"; fuel.value="200000";
  byId.get("pick-calc").fire("click");
  assert.match(byId.get("pick-live").innerHTML,/신한카드 Deep Oil · 대상 거래 계산 완료/);
  assert.match(byId.get("pick-live").innerHTML,/15,000원/);
  fuel.value="250000";
  byId.get("pick-calc").fire("click");
  assert.match(byId.get("pick-live").innerHTML,/신한카드 Deep Oil · 상세 입력 형식 또는 합계 확인/);
  spend.forEach(x=>x.value=""); fuel.value=""; prev.value="";
  spend.find(x=>x.getAttribute("data-cat")==="online").value="100000";
  naverOnline.value="100000";
  byId.get("pick-calc").fire("click");
  assert.match(byId.get("pick-live").innerHTML,/네이버페이 라인프렌즈 신한카드 · 대상 거래 계산 완료/);
  assert.match(byId.get("pick-live").innerHTML,/네이버페이 라인프렌즈 신한카드<\/h3>.*?2\.00%/);
  console.log("PASS staged browser JS boot, button events, static/live TOP5 names and rates, zero state, footer");
})().catch(e=>{console.error(e);process.exit(1)});
