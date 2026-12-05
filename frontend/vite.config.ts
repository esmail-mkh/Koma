import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { defineConfig, Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import wails from '@wailsio/runtime/plugins/vite'

function copyDirRecursive(srcDir: string, dstDir: string) {
  if (!existsSync(srcDir)) return
  mkdirSync(dstDir, { recursive: true })
  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    const src = join(srcDir, entry.name)
    const dst = join(dstDir, entry.name)
    if (entry.isDirectory()) {
      copyDirRecursive(src, dst)
    } else if (entry.isFile()) {
      copyFileSync(src, dst)
    }
  }
}

function pdfjsStaticAssetsPlugin(): Plugin {
  const pkgRoot = resolve(__dirname, 'node_modules/pdfjs-dist')
  const assetDirs = [
    { prefix: '/pdfjs/cmaps/', dir: join(pkgRoot, 'cmaps') },
    { prefix: '/pdfjs/standard_fonts/', dir: join(pkgRoot, 'standard_fonts') },
  ]
  let outDir = resolve(__dirname, 'dist')

  return {
    name: 'koma-pdfjs-assets',
    configResolved(config) {
      outDir = resolve(__dirname, config.build.outDir)
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const reqUrl = (req.url || '').split('?')[0]
        for (const { prefix, dir } of assetDirs) {
          if (!reqUrl.startsWith(prefix)) continue
          const rel = decodeURIComponent(reqUrl.slice(prefix.length))
          if (!rel || rel.includes('..') || rel.includes('\\')) {
            res.statusCode = 404
            res.end()
            return
          }
          const target = resolve(dir, rel)
          if (!target.startsWith(dir) || !existsSync(target) || !statSync(target).isFile()) {
            res.statusCode = 404
            res.end()
            return
          }
          const ext = extname(target).toLowerCase()
          const contentType =
            ext === '.bcmap'
              ? 'application/octet-stream'
              : ext === '.pfb'
                ? 'application/octet-stream'
                : ext === '.ttf'
                  ? 'font/ttf'
                  : 'application/octet-stream'
          res.setHeader('Content-Type', contentType)
          res.setHeader('Cache-Control', 'public, max-age=3600')
          res.end(readFileSync(target))
          return
        }
        next()
      })
    },
    writeBundle() {
      copyDirRecursive(join(pkgRoot, 'cmaps'), join(outDir, 'pdfjs/cmaps'))
      copyDirRecursive(join(pkgRoot, 'standard_fonts'), join(outDir, 'pdfjs/standard_fonts'))
    },
  }
}

const rootVersionPath = resolve(__dirname, '../VERSION')
const appVersion = existsSync(rootVersionPath)
  ? readFileSync(rootVersionPath, 'utf-8').trim() || '1.2.3'
  : '1.2.3'

// https://vitejs.dev/config/
export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  server: {
    host: '127.0.0.1',
    port: Number(process.env.WAILS_VITE_PORT) || 9245,
    strictPort: true,
  },
  build: {
    target: 'chrome74',
    cssTarget: 'chrome74',
  },
  plugins: [react(), wails('./bindings'), pdfjsStaticAssetsPlugin()],
})
