import { readFile } from 'node:fs/promises'
import { defineConfig, type Connect } from 'vite'
import react from '@vitejs/plugin-react'

// vite preview has no Pages Functions. Show the dated backup with the same
// fallback label as a disconnected client. Only the deployed function updates it.
const localGuide: Connect.NextHandleFunction = async (req, res, next) => {
  const u = new URL(req.url || '/', 'http://localhost')
  if (u.pathname !== '/api/plan/food') return next()
  const city = u.searchParams.get('city') || ''
  if (!/^[a-z-]{2,24}$/.test(city)) {
    res.statusCode = 400
    res.end()
    return
  }
  try {
    const body = JSON.parse(await readFile('public/food/' + city + '.json', 'utf8'))
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ ...body, retryAfter: Date.now() + 60000 }))
  } catch {
    res.statusCode = 404
    res.end()
  }
}
export default defineConfig({
  base: '/plan/',
  plugins: [
    react(),
    {
      name: 'local-guide',
      configureServer(s) {
        s.middlewares.use(localGuide)
      },
      configurePreviewServer(s) {
        s.middlewares.use(localGuide)
      },
    },
  ],
  server: { host: '127.0.0.1' },
  build: {
    target: 'es2022',
    assetsInlineLimit: 1200,
    reportCompressedSize: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules\/(react|react-dom|scheduler)\// },
            { name: 'catalog', test: /src\/data\// },
          ],
        },
        assetFileNames: 'assets/m-[name]-[hash][extname]',
        chunkFileNames: 'assets/m-[name]-[hash].js',
        entryFileNames: 'assets/m-[name]-[hash].js',
      },
    },
  },
})
