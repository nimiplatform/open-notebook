'use client'
import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'
import { waitForNimiShell, type NimiAppScope } from '@nimiplatform/app-shell'
import { queryClient } from '@/lib/api/query-client'
import { setNotebookBackend } from '@/lib/nimi/client'
import { useTranslation } from '@/lib/hooks/use-translation'
import { Button } from '@/components/ui/button'
import { DesktopShellMount } from './DesktopShellMount'

const WebBoundary = dynamic(() => import('./NimiWebBoundary').then(module => module.NimiWebBoundary), { ssr: false })

export function NimiBoundary({ children }: { children: React.ReactNode }) {
  if (process.env.NEXT_PUBLIC_NIMI_WEB === '1') return <WebBoundary>{children}</WebBoundary>
  return <NativeBoundary>{children}</NativeBoundary>
}

function NativeBoundary({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation()
  const [scope, setScope] = useState<NimiAppScope | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const lifetime = new AbortController()
    const { signal } = lifetime
    void waitForNimiShell({ signal }).then(shell => {
      if (signal.aborted) return
      const sync = () => setScope(shell.scope)
      shell.addEventListener('nimi:scope-change', sync, { signal })
      shell.addEventListener('nimi:revoked', () => setScope(null), { signal })
      sync()
    }).catch(cause => {
      if (!signal.aborted) setError(errorMessage(cause))
    })
    return () => lifetime.abort()
  }, [attempt])

  return (
    <>
      <DesktopShellMount />
      {scope ? (
        <DesktopWorkspace scope={scope} key={scope.viewKey}>{children}</DesktopWorkspace>
      ) : (
        <main className="grid min-h-screen place-items-center p-8">
          {error ? (
            <section className="max-w-lg space-y-4">
              <p role="alert">{error}</p>
              <Button onClick={() => { setError(''); setAttempt(value => value + 1) }}>{t('common.retry')}</Button>
            </section>
          ) : <p role="status">{t('nimi.connect')}</p>}
        </main>
      )}
    </>
  )
}

function errorMessage(error: unknown) {
  return error && typeof error === 'object' && 'message' in error ? String(error.message) : String(error)
}

function DesktopWorkspace({ scope, children }: { scope: NimiAppScope; children: React.ReactNode }) {
  const { t } = useTranslation()
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [remoteError, setRemoteError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout>
    // Only the Host sees a worker exit or a closed PC tunnel. Authorization is
    // already owned by the shell. A failed launch waits for explicit retry.
    async function checkWorkspace() {
      try {
        const { invokeShell } = await import('@nimiplatform/app-shell/runtime')
        if (!active || scope.signal.aborted) return
        const workspace = await invokeShell<{ apiUrl: string; remoteAccessError?: string }>('notebook.workspace', {})
        if (!active || scope.signal.aborted) return
        setNotebookBackend(workspace.apiUrl)
        setRemoteError(workspace.remoteAccessError || '')
        setReady(true)
        timer = setTimeout(checkWorkspace, 5000)
      } catch (cause) {
        if (active && !scope.signal.aborted) setError(errorMessage(cause))
      }
    }
    void checkWorkspace()
    return () => {
      active = false
      clearTimeout(timer)
      setNotebookBackend('')
      queryClient.clear()
    }
  }, [scope, attempt])

  if (error) return (
    <main className="grid min-h-screen place-items-center p-8">
      <section className="max-w-lg space-y-4">
        <p role="alert" className="break-words">{error}</p>
        <Button onClick={() => { setError(''); setReady(false); setAttempt(value => value + 1) }}>
          {t('common.retry')}
        </Button>
      </section>
    </main>
  )
  if (!ready) return <p role="status" className="p-6">{t('common.loading')}</p>
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      {remoteError && (
        <aside role="status" className="shrink-0 border-b bg-muted p-3 text-sm">
          <strong>{t('nimi.webProviderFailed')}</strong>
          <details>
            <summary>{t('nimi.webDetails')}</summary>
            <p className="break-words">{remoteError}</p>
          </details>
        </aside>
      )}
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  )
}
