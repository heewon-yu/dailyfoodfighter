// Cloudflare Pages Function: same-origin gateway for the public benefit search.
// Proxies to the policy-benefit-api Worker and adds a small `meta` block so the
// UI can show when the underlying D1 rows were last verified.
interface Env {
  BENEFITS_WORKER_ORIGIN: string;
}
type Context = {
  request: Request;
  env: Env;
};
const noStore = { 'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

// D1 stores last_verified_at/updated_at as UTC 'YYYY-MM-DD HH:MM:SS'
// (CURRENT_TIMESTAMP). Convert that value to the KST label the screens show.
function kstLabel(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(value.trim());
  if (!match) return null;
  const utc = new Date(`${match[1]}T${match[2]}:${match[3]}:${match[4] || '00'}Z`);
  if (Number.isNaN(utc.getTime())) return null;
  const kst = new Date(utc.getTime() + 9 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${kst.getUTCFullYear()}-${pad(kst.getUTCMonth() + 1)}-${pad(kst.getUTCDate())} ` +
    `${pad(kst.getUTCHours())}:${pad(kst.getUTCMinutes())} KST`;
}

export async function onRequestGet(context: Context): Promise<Response> {
  // Public Worker origin is not a secret. The deployment-specific env var
  // may override this address when migrating infrastructure.
  const raw = context.env.BENEFITS_WORKER_ORIGIN?.trim() || "https://policy-benefit-api.leemovie89.workers.dev/";
  if (!raw) {
    return new Response(JSON.stringify({error:'benefit service not yet connected'}),
      {status:503,headers:noStore});
  }
  let origin: URL;
  try {
    origin = new URL(raw);
    if(origin.protocol!=='https:' || origin.username || origin.password ||
       origin.search || origin.hash || origin.pathname!=='/')
      throw new Error('invalid origin');
  } catch {
    return new Response(JSON.stringify({error:'invalid service configuration'}),
      {status:503,headers:noStore});
  }
  const source=new URL(context.request.url);
  const target=new URL('/api/programs',origin);
  for(const key of ['category','region','q','topic','limit','offset','availability','subtopic','collection','cursor','agency']){
    const value=source.searchParams.get(key);
    if(value!==null)target.searchParams.set(key,value.slice(0,key==='cursor'?340:120));
  }
  // Newest verified row across the public catalogue. Ordering in the Worker is
  // updated_at DESC, so the first row of the broadest availability view carries
  // the latest last_verified_at. Only the first page is measured: later pages of
  // one scan pass the same meta. Failures only omit the meta block.
  const firstPage = !source.searchParams.get('cursor') && !Number(source.searchParams.get('offset') || 0);
  const latest=new URL('/api/programs',origin);
  latest.searchParams.set('limit','1');
  latest.searchParams.set('availability','review');
  const noMeta: Promise<Response|null> = Promise.resolve(null);
  try {
    const [response, latestResponse] = await Promise.all([
      fetch(target.toString(),{
        headers:{Accept:'application/json'},
        signal:AbortSignal.timeout(8000)
      }),
      firstPage ? fetch(latest.toString(),{
        headers:{Accept:'application/json'},
        signal:AbortSignal.timeout(8000)
      }).catch(()=>null) : noMeta
    ]);
    if(!response.ok)return new Response(JSON.stringify({error:'benefit database unavailable'}),
      {status:503,headers:noStore});
    const payload:unknown=await response.json();
    if(!payload || typeof payload!=='object' || !('items' in payload) ||
       !Array.isArray((payload as {items:unknown}).items))
      throw new Error('bad response');
    const body=payload as Record<string,unknown>;
    let verifiedAt:string|null=null;
    try{
      if(latestResponse?.ok){
        const newest:unknown=await latestResponse.json();
        const first=(newest as {items?:Array<{last_verified_at?:unknown}>}).items?.[0];
        if(typeof first?.last_verified_at==='string')verifiedAt=first.last_verified_at;
      }
    }catch{/* Meta must never break public search. */}
    const existingMeta=(typeof body.meta==='object' && body.meta!==null)
      ? body.meta as Record<string,unknown> : {};
    const meta=verifiedAt
      ? {...existingMeta,last_updated_at:verifiedAt,last_updated_at_kst:kstLabel(verifiedAt)}
      : existingMeta;
    return new Response(JSON.stringify({...body,meta}),{
      headers:{'Content-Type':'application/json; charset=utf-8',
        'Cache-Control':'public, max-age=30, s-maxage=60',
        'X-Content-Type-Options':'nosniff'}
    });
  }catch{
    return new Response(JSON.stringify({error:'benefit database unavailable'}),
      {status:503,headers:noStore});
  }
}
