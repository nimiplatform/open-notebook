import { readFileSync } from 'node:fs'
import path from 'node:path'
import {
  parseAppManifestV2,
  projectShellBootstrapFromManifest,
} from '@nimiplatform/app-tools/vite'
import type { NextConfig } from 'next'

const desktopShellBootstrap = projectShellBootstrapFromManifest(
  parseAppManifestV2(readFileSync(path.resolve(process.cwd(), '..', 'nimi.app.yaml'), 'utf8')),
  { carrier: 'native' },
)

const nextConfig: NextConfig = {
  output: 'standalone',
  env: {
    NEXT_PUBLIC_NIMI_SHELL_BOOTSTRAP: JSON.stringify(desktopShellBootstrap),
  },
  // The installed standalone server lives inside the signed Electron bundle.
  experimental: { isrFlushToDisk: process.env.NIMI_NOTEBOOK_DESKTOP_BUILD !== '1' },
  distDir: process.env.NIMI_NEXT_DIST_DIR || '.next',
  allowedDevOrigins: ['127.0.0.1'],
  outputFileTracingRoot: path.resolve(process.cwd(), '..'),
  // Next traces Sharp's add-on but can omit the libvips libraries it loads at runtime.
  outputFileTracingIncludes: {
    '/*': [
      '../node_modules/@img/sharp-win32-x64/lib/*.dll',
      '../node_modules/@img/sharp-libvips-darwin-arm64/lib/*.dylib',
    ],
  },
  turbopack: { root: path.resolve(process.cwd(), '..') },
  devIndicators: false,
}
export default nextConfig
