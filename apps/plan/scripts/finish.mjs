import { readFile, readdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const load = async (p) => JSON.parse(await readFile(p, 'utf8'))
const credits = {
  ...(await load('docs/research/hero.credits.json')),
  ...(await load('docs/research/places.credits.json')),
}
const safe = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const photos = await readdir('dist/images/photos')
const cards = photos
  .filter((f) => !f.endsWith('-sm.webp'))
  .sort()
  .map((f) => {
    const meta = credits[f.slice(0, -5)]
    if (
      !meta?.title ||
      !meta.author ||
      !meta.license ||
      !meta.url.startsWith('https://commons.wikimedia.org/') ||
      !meta.licUrl.startsWith('https://')
    )
      throw Error('Missing credit for ' + f)
    return (
      '<li><img alt="" width="100" height="70" loading="lazy" src="./images/photos/' +
      safe(f) +
      '"><div><a href="' +
      safe(meta.url) +
      '">' +
      safe(meta.title) +
      '</a><br>© ' +
      safe(meta.author) +
      ' · <a href="' +
      safe(meta.licUrl) +
      '">' +
      safe(meta.license) +
      '</a></div></li>'
    )
  })
let page =
  '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>사진과 라이선스 · 모여</title><style>body{font-family:system-ui,sans-serif;max-width:820px;margin:32px auto;padding:0 20px;color:#172641;line-height:1.6;word-break:keep-all;overflow-wrap:anywhere}a{color:#1353cc}ul{list-style:none;padding:0}li{display:flex;align-items:center;padding:16px 0;border-top:1px solid #e5e5e5;gap:16px}img{object-fit:cover;border-radius:9px}pre{font-size:12px;white-space:pre-wrap}</style><body><a href="/plan/">← 모여로 돌아가기</a><h1>사진과 라이선스</h1><p>Wikimedia Commons에서 제공한 사진을 크기 조절과 WebP 압축 후 사용합니다. 화면 비율에 따라 일부가 잘려 보입니다. 작은 사진에도 원본과 같은 라이선스가 적용되며, 동일조건변경허락 대상은 같은 조건으로 제공합니다. 제목을 누르면 원본 파일과 제작자, 라이선스 이력을 볼 수 있습니다.</p><p><a href="#code">글꼴·오픈소스 라이선스</a></p><ul>' +
  cards.join('\n') +
  '</ul><h2 id="code">글꼴·오픈소스 라이선스</h2><p><a href="/plan/licenses/Pretendard.txt">Pretendard Variable</a></p>'
for (const name of ['react', 'react-dom', 'scheduler', 'zod', 'lucide-react', 'leaflet']) {
  const license = await readFile('node_modules/' + name + '/LICENSE', 'utf8')
  page += '<details><summary>' + name + '</summary><pre>' + safe(license.replace(/[ \t\r]+$/gm, '')) + '</pre></details>'
}
await writeFile('dist/credits.html', page + '</body></html>\n')
const assets = await readdir('dist/assets')
if (assets.some((x) => /^[._]/.test(x))) throw Error('빌드 자산 이름을 확인하세요.')
const preload = [
  '',
  'manifest.webmanifest',
  'mark.svg',
  'app-192.png',
  'app-512.png',
  'pretendard.woff2',
  'images/photos/hong-kong.webp',
  ...assets.map((f) => 'assets/' + f),
]
const template = await readFile('scripts/worker.js', 'utf8')
const hash = createHash('sha256')
  .update(template)
  .update(await readFile('dist/index.html'))
  .update(assets.join(','))
  .digest('hex')
  .slice(0, 14)
await writeFile(
  'dist/sw.js',
  template
    .replace('__VERSION__', hash)
    .replace('__SHELL_FILES__', JSON.stringify(preload.map((p) => '/plan/' + p))),
)
console.log('모여 앱 셸', hash, '· 캐시 파일', preload.length, '· 사진 출처', cards.length)
