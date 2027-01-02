import { cp, readFile, readdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
const site = resolve('../..')
if (
  process.cwd() !== resolve(site, 'apps/plan') ||
  !(await readFile(resolve(site, '_routes.json'), 'utf8')).includes('/api/*')
)
  throw Error('DailyFoodFighter의 apps/plan 폴더에서 실행하세요.')
const target = resolve(site, 'plan')
if (!(await readFile('dist/index.html', 'utf8')).includes('/plan/assets/'))
  throw Error('먼저 npm run build를 실행하세요.')
const files = await readdir('dist/assets')
const old = await readdir(resolve(target, 'assets')).catch(() => [])
await cp('dist', target, { recursive: true })
for (const key of old) {
  if (/^m-[\w.-]+\.(js|css|png)$/.test(key) && !files.includes(key))
    await rm(resolve(target, 'assets', key))
}
for (const file of ['functions/api/plan/food.js', 'functions/_lib/plan/food.js'])
  await cp(file, resolve(site, file))
console.log('plan/ 정적 파일과 맛집 Pages Function을 준비했습니다. git diff에서 범위를 확인하세요.')
