import { collectFood, regions } from '../functions/_lib/plan/food.js'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
await mkdir('public/food', { recursive: true })
for (const city of Object.keys(regions)) {
  const file = 'public/food/' + city + '.json'
  const prev = await readFile(file, 'utf8')
    .then(JSON.parse)
    .catch(() => null)
  if (prev && Date.now() - prev.checked < 86400000 && !process.argv.includes('--force')) continue
  try {
    const data = await collectFood(city)
    if (prev?.items.length > 5 && data.items.length < prev.items.length / 3)
      throw new Error('partial result')
    await writeFile(file, JSON.stringify(data) + '\n')
    console.log(city, data.items.length)
  } catch (e) {
    console.error(city, e.message)
    process.exitCode = 1
  }
  await delay(1150)
}
