'use client'
import { useEffect, useState } from 'react'
import { waitForNimiShell, type NimiAppScope } from '@nimiplatform/app-shell'
import { bindNotebookWebScope } from '@/lib/nimi/web-transport'
import { setNotebookBackend } from '@/lib/nimi/client'
import { useTranslation } from '@/lib/hooks/use-translation'
import { WebWorkspaceScope } from './WebWorkspaceScope'
import { queryClient } from '@/lib/api/query-client'

const REVOCATION_REASON_CODES = new Set([
  'RUNTIME_CLIENT_SOURCE_PAUSED',
  'RUNTIME_CLIENT_NOT_ADMITTED',
  'SOURCE_NOT_ALLOWED',
  'RUNTIME_CLIENT_CONTEXT_INVALID',
  'PRIMARY_RUNTIME_BINDING_CHANGED',
  'RUNTIME_CLIENT_SOURCE_CHANGED',
])

export function NimiWebBoundary({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation()
  const [failed, setFailed] = useState(false)
  const [scope, setScope] = useState<NimiAppScope | null>(null)
  const [viewKey, setViewKey] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    let boundViewKey: string | null = null
    let cleanupShell: (() => void) | undefined

    void waitForNimiShell({ signal: controller.signal })
      .then((shell) => {
        if (controller.signal.aborted) return

        const resetWorkspace = () => {
          const hadBound = boundViewKey !== null
          boundViewKey = null
          bindNotebookWebScope(null)
          if (hadBound) {
            queryClient.clear()
            setNotebookBackend('')
            window.history.replaceState(null, '', window.location.pathname + '#/notebooks')
          }
          setScope(null)
          setViewKey(null)
        }

        const sync = () => {
          const snap = shell.snapshot
          const revoked = Boolean(snap?.pendingRevocation)
            || REVOCATION_REASON_CODES.has(snap?.issue?.reasonCode ?? '')
            || snap?.identity?.status !== 'signed-in'

          if (revoked) {
            resetWorkspace()
            return
          }

          const currentScope = shell.scope
          const stableViewKey = snap.webView?.viewKey ?? (currentScope ? snap.identity.viewKey : null)

          if (!stableViewKey) {
            resetWorkspace()
            return
          }

          if (boundViewKey && boundViewKey !== stableViewKey) {
            queryClient.clear()
            setNotebookBackend('')
            window.history.replaceState(null, '', window.location.pathname + '#/notebooks')
          }
          boundViewKey = stableViewKey

          bindNotebookWebScope(currentScope)
          if (currentScope) {
            setNotebookBackend(window.location.origin)
          }
          setViewKey(stableViewKey)
          setScope(currentScope)
        }

        sync()
        const onChange = () => sync()
        const onRevoked = () => resetWorkspace()
        shell.addEventListener('nimi:ready', onChange)
        shell.addEventListener('nimi:scope-change', onChange)
        shell.addEventListener('nimi:state-change', onChange)
        shell.addEventListener('nimi:revoked', onRevoked)
        cleanupShell = () => {
          shell.removeEventListener('nimi:ready', onChange)
          shell.removeEventListener('nimi:scope-change', onChange)
          shell.removeEventListener('nimi:state-change', onChange)
          shell.removeEventListener('nimi:revoked', onRevoked)
        }
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })

    return () => {
      controller.abort()
      cleanupShell?.()
    }
  }, [])

  return (
    <div className="notebook-web-shell">
      {viewKey ? (
        <WebWorkspaceScope.Provider key={viewKey} value={scope}>
          {children}
        </WebWorkspaceScope.Provider>
      ) : (
        <main className="grid flex-1 place-items-center p-6">
          <section className="max-w-xl space-y-4">
            <h1 className="text-2xl font-semibold">{t('nimi.webWorkspace')}</h1>
            <p role={failed ? 'alert' : 'status'}>{t(failed ? 'nimi.webProviderFailed' : 'nimi.webConnect')}</p>
            <p className="text-sm text-muted-foreground">{t('nimi.webStorage')}</p>
          </section>
        </main>
      )}
    </div>
  )
}
