import { env } from '$env/dynamic/private';
import { json, type RequestHandler } from '@sveltejs/kit';

// Same-origin read-only gateway. Never expose ingest credentials or public API keys.
// D1 stores last_verified_at/updated_at as UTC; the UI shows the KST label below.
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

export const GET: RequestHandler = async ({ url, fetch }) => {
  const base = env.WORKER_API_BASE_URL?.trim().replace(/\/$/, '');
  if (!base) return json({error:'public program database is not configured'}, {status:503, headers:{'Cache-Control':'no-store'}});
  let worker: URL;
  try {
    worker = new URL(base);
    if (worker.protocol !== 'https:' || worker.username || worker.password || worker.search || worker.hash)
      throw new Error('invalid worker endpoint');
  } catch {
    return json({error:'public API configuration invalid'}, {status:503});
  }
  const allowed=['category','q','region','topic','limit','offset','availability','subtopic','collection','cursor','agency'];
  const target=new URL('/api/programs', worker.origin);
  for(const key of allowed){
    const value=url.searchParams.get(key);
    if(value!==null)target.searchParams.set(key,value.slice(0,key==='cursor'?340:120));
  }
  const firstPage = !url.searchParams.get('cursor') && !Number(url.searchParams.get('offset') || 0);
  const latest=new URL('/api/programs', worker.origin);
  latest.searchParams.set('limit','1');
  latest.searchParams.set('availability','review');
  try {
    const [upstream, latestUpstream] = await Promise.all([
      fetch(target.toString(), {headers:{Accept:'application/json'}, signal:AbortSignal.timeout(8000)}),
      firstPage
        ? fetch(latest.toString(), {headers:{Accept:'application/json'}, signal:AbortSignal.timeout(8000)}).catch(()=>null)
        : Promise.resolve(null)
    ]);
    if(!upstream.ok) return json({error:'public database unavailable'}, {status:503, headers:{'Cache-Control':'no-store'}});
    const data=await upstream.json();
    if(!data || !Array.isArray(data.items)) throw new Error('unexpected format');
    let verifiedAt: string | null = null;
    try {
      if (latestUpstream?.ok) {
        const newest = await latestUpstream.json();
        const first = newest?.items?.[0];
        if (typeof first?.last_verified_at === 'string') verifiedAt = first.last_verified_at;
      }
    } catch { /* Meta must never break public search. */ }
    const meta = verifiedAt
      ? {last_updated_at:verifiedAt, last_updated_at_kst:kstLabel(verifiedAt)}
      : {};
    return json({items:data.items,limit:data.limit,offset:data.offset,nextCursor:data.nextCursor,meta},{
      headers:{'Cache-Control':'public, max-age=30, s-maxage=60'}
    });
  } catch {
    return json({error:'public database unavailable'}, {status:503, headers:{'Cache-Control':'no-store'}});
  }
};
