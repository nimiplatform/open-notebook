'use client'

import { useEffect } from 'react'
import type { NimiShellBootstrap } from '@nimiplatform/app-shell'

function readDesktopShellBootstrap(): NimiShellBootstrap | undefined {
  if (typeof __NIMI_APP_SHELL_BOOTSTRAP__ !== 'undefined') {
    return __NIMI_APP_SHELL_BOOTSTRAP__
  }
  const raw = process.env.NEXT_PUBLIC_NIMI_SHELL_BOOTSTRAP
  if (!raw) return undefined
  try {
    return JSON.parse(raw) as NimiShellBootstrap
  } catch {
    return undefined
  }
}

export function DesktopShellMount() {
  useEffect(() => {
    if (typeof document === 'undefined') return
    const bootstrap = readDesktopShellBootstrap()
    if (!document.getElementById('nimi-shell-bootstrap') && bootstrap) {
      const script = document.createElement('script')
      script.type = 'application/json'
      script.id = 'nimi-shell-bootstrap'
      script.textContent = JSON.stringify(bootstrap)
      document.head.appendChild(script)
    }
    let cancelled = false
    void import('@nimiplatform/app-shell/runtime').then(({ ensureNimiShellMounted }) => {
      if (!cancelled) {
        ensureNimiShellMounted(document)
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  return null
}
