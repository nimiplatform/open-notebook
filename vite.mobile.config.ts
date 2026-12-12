import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import {
  parseAppManifestV2,
  projectShellBootstrapFromManifest,
  serializeSafeJsonForScript,
} from '@nimiplatform/app-tools/vite'
import { mobileAccess } from './capacitor.config.ts'

const root = import.meta.dirname
const require = createRequire(import.meta.url)

function buildMobileShellBootstrap() {
  const manifest = parseAppManifestV2(fs.readFileSync(path.join(root, 'nimi.app.yaml'), 'utf8'))
  return projectShellBootstrapFromManifest(manifest, {
    carrier: 'mobile',
  })
}

const mobileShellBootstrap = buildMobileShellBootstrap()

function notebookMobileShellPreload(): Plugin {
  const appShellEntry = require.resolve('@nimiplatform/app-shell')
  const preloadPath = path.resolve(path.dirname(appShellEntry), 'browser', 'shell-preload.js')
  const preloadSource = fs.readFileSync(preloadPath, 'utf8')
  const preloadFileName = 'nimi-shell-preload.js'

  return {
    name: 'notebook-mobile-shell-preload',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url || '/').split('?')[0]
        if (pathname !== `/${preloadFileName}`) {
          next()
          return
        }
        res.writeHead(200, {
          'Content-Type': 'text/javascript; charset=utf-8',
          'Cache-Control': 'no-store',
        })
        res.end(preloadSource)
      })
    },
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const headSnippet = [
          `<script type="application/json" id="nimi-shell-bootstrap">${serializeSafeJsonForScript(buildMobileShellBootstrap())}</script>`,
          `<script src="/${preloadFileName}"></script>`,
        ].join('')
        if (/<script\s+type=["']module["']/iu.test(html)) {
          return html.replace(/<script\s+type=["']module["']/iu, (match) => `${headSnippet}${match}`)
        }
        return html.replace(/<\/head>/iu, `${headSnippet}</head>`)
      },
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: preloadFileName,
        source: preloadSource,
      })
    },
  }
}

export default defineConfig({
  envDir: false,
  root: path.join(root, 'frontend/mobile'), publicDir: path.join(root, 'frontend/public'),
  plugins: [notebookMobileShellPreload(), react(), tailwindcss(), { name: 'notebook-mobile-no-next-server', resolveId(id) {
    if (id.startsWith('next/') || id === 'server-only') throw new Error(`Review the mobile consumer of ${id}; Next servers are not packaged in Android.`)
  } }],
  resolve: { alias: [
    { find: '@/components/ui/md-editor-loader', replacement: path.join(root, 'frontend/src/mobile/md-editor.ts') },
    { find: '@/lib/navigation', replacement: path.join(root, 'frontend/src/mobile/navigation.tsx') },
    { find: '@', replacement: path.join(root, 'frontend/src') },
  ], dedupe: ['react', 'react-dom', 'react/jsx-runtime', 'i18next', 'react-i18next', '@radix-ui/react-context', '@radix-ui/react-dialog', '@radix-ui/react-dismissable-layer', '@radix-ui/react-focus-guards', '@radix-ui/react-focus-scope', '@radix-ui/react-portal'] },
  define: {
    __NOTEBOOK_MOBILE_CONFIG__: JSON.stringify(mobileAccess),
    __NIMI_APP_SHELL_BOOTSTRAP__: JSON.stringify(mobileShellBootstrap),
    'process.env.NEXT_PUBLIC_NIMI_WEB': '"1"',
    'process.env.NEXT_PUBLIC_API_TIMEOUT_MS': 'undefined',
  },
  css: { postcss: { plugins: [] } },
  build: { outDir: path.join(root, 'dist-mobile'), emptyOutDir: true, target: 'chrome120', rollupOptions: {
    input: { index: path.join(root, 'frontend/mobile/index.html') },
  } },
})
