'use client'
import dynamic from 'next/dynamic'
import { useCallback, useEffect, useRef, useState } from 'react'
import { waitForNimiShell, type NimiAppScope, type NimiShellElement } from '@nimiplatform/app-shell'
import { queryClient } from '@/lib/api/query-client'
import { setNotebookBackend } from '@/lib/nimi/client'
import { useTranslation } from '@/lib/hooks/use-translation'
import { Button } from '@/components/ui/button'
import { DesktopShellMount } from './DesktopShellMount'

const WebBoundary = dynamic(() => import('./NimiWebBoundary').then(module => module.NimiWebBoundary), { ssr: false })

const SESSION_INVALIDATION_CODES = new Set([
  'session-invalid',
  'revoked',
  'account-changed',
  'runtime-restarted',
  'process-replaced',
  'runtime-unauthenticated',
  'runtime-permission-denied',
  'protected-carrier-required',
  'runtime-service-unavailable',
  'runtime-service-untrusted',
  'runtime-service-error-unclassified',
  'runtime-service-repair-required',
  'presence-expired',
  'project-changed',
  'local-app-snapshot-unavailable',
  'runtime-access-denied',
  'forbidden-renderer-access',
  'runtime-client-source-paused',
  'runtime-client-not-admitted',
  'source-not-allowed',
  'runtime-client-context-invalid',
  'primary-runtime-binding-changed',
  'runtime-client-source-changed',
])

export function NimiBoundary({ children }: { children: React.ReactNode }) {
  if (process.env.NEXT_PUBLIC_NIMI_WEB === '1') return <WebBoundary>{children}</WebBoundary>
  return <NativeBoundary>{children}</NativeBoundary>
}

function NativeBoundary({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation()
  const [shell, setShell] = useState<NimiShellElement | null>(null)
  const [scope, setScope] = useState<NimiAppScope | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  const invalidateScope = useCallback((invalidated: NimiAppScope) => {
    setScope(current => current === invalidated ? null : current)
  }, [])

  useEffect(() => {
    const lifetime = new AbortController()
    const { signal } = lifetime
    void waitForNimiShell({ signal }).then(resolvedShell => {
      if (signal.aborted) return
      setShell(resolvedShell)
      const sync = () => {
        if (resolvedShell.snapshot.revoked) {
          setScope(null)
          return
        }
        const next = resolvedShell.snapshot.view?.scope
        setScope(next && !next.signal.aborted ? next : null)
      }
      resolvedShell.addEventListener('nimi:scope-change', sync, { signal })
      resolvedShell.addEventListener('nimi:state-change', sync, { signal })
      resolvedShell.addEventListener('nimi:revoked', () => setScope(null), { signal })
      sync()
    }).catch(cause => {
      if (!signal.aborted) setError(errorMessage(cause))
    })
    return () => lifetime.abort()
  }, [attempt])

  useEffect(() => {
    if (!scope) return
    const onAbort = () => invalidateScope(scope)
    if (scope.signal.aborted) {
      queueMicrotask(onAbort)
      return
    }
    scope.signal.addEventListener('abort', onAbort, { once: true })
    return () => scope.signal.removeEventListener('abort', onAbort)
  }, [scope, invalidateScope])

  const activeScope = scope && !scope.signal.aborted ? scope : null

  return (
    <>
      <DesktopShellMount />
      {activeScope ? (
        <DesktopWorkspace
          scope={activeScope}
          shell={shell}
          onSessionInvalidated={invalidateScope}
          key={activeScope.viewKey}
        >
          {children}
        </DesktopWorkspace>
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

function normalizeCode(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase().replaceAll('_', '-') : ''
}

function isSessionInvalidationError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const record = error as {
    code?: unknown
    reasonCode?: unknown
    envelope?: { code?: unknown; reasonCode?: unknown }
  }
  return [
    record.code,
    record.reasonCode,
    record.envelope?.code,
    record.envelope?.reasonCode,
  ].some(candidate => SESSION_INVALIDATION_CODES.has(normalizeCode(candidate)))
}

function DesktopWorkspace({
  scope,
  shell,
  onSessionInvalidated,
  children,
}: {
  scope: NimiAppScope
  shell: NimiShellElement | null
  onSessionInvalidated: (scope: NimiAppScope) => void
  children: React.ReactNode
}) {
  const { t } = useTranslation()
  const [ready, setReady] = useState(false)
  const [startupError, setStartupError] = useState('')
  const [probeError, setProbeError] = useState('')
  const [remoteError, setRemoteError] = useState('')
  const [retrying, setRetrying] = useState(false)
  const retryRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    let active = true
    let workspaceReady = false
    let inFlight = false
    let timer: ReturnType<typeof setTimeout> | undefined

    async function isSessionStillValid(): Promise<boolean> {
      if (scope.signal.aborted) return false
      if (shell) {
        if (shell.snapshot.revoked || shell.snapshot.view?.scope !== scope) return false
        if (typeof shell.session?.recheck === 'function') {
          try {
            await shell.session.recheck()
          } catch {
            return false
          }
          if (scope.signal.aborted || shell.snapshot.revoked || shell.snapshot.view?.scope !== scope) return false
          return true
        }
      }
      const authStatus = (scope as { client?: { auth?: { status?: () => Promise<{ sessionBound?: boolean }> } } }).client?.auth?.status
      if (typeof authStatus === 'function') {
        try {
          const status = await authStatus()
          if (!status?.sessionBound) return false
        } catch {
          return false
        }
      }
      return !scope.signal.aborted && (!shell || (!shell.snapshot.revoked && shell.snapshot.view?.scope === scope))
    }

    // Only the Host sees a worker exit or a closed PC tunnel. Authorization is
    // already owned by the shell. A failed initial launch waits for explicit
    // retry; after mount, transient probe errors warn inline while auth is valid.
    async function checkWorkspace(manual = false) {
      if (!active || scope.signal.aborted || inFlight) return
      inFlight = true
      clearTimeout(timer)
      timer = undefined
      if (manual) {
        setRetrying(true)
        if (!workspaceReady) setStartupError('')
      }
      try {
        const { invokeShell } = await import('@nimiplatform/app-shell/runtime')
        if (!active || scope.signal.aborted) return
        const workspace = await invokeShell<{ apiUrl: string; remoteAccessError?: string }>('notebook.workspace', {})
        if (!active || scope.signal.aborted) return
        setNotebookBackend(workspace.apiUrl)
        setRemoteError(workspace.remoteAccessError || '')
        setStartupError('')
        setProbeError('')
        workspaceReady = true
        setReady(true)
        timer = setTimeout(() => { void checkWorkspace() }, 5000)
      } catch (cause) {
        if (!active || scope.signal.aborted) return
        if (isSessionInvalidationError(cause) || !(await isSessionStillValid())) {
          if (active) onSessionInvalidated(scope)
          return
        }
        if (!active || scope.signal.aborted) return
        const message = errorMessage(cause)
        if (workspaceReady) {
          setProbeError(message)
          timer = setTimeout(() => { void checkWorkspace() }, 5000)
        } else {
          setStartupError(message)
        }
      } finally {
        inFlight = false
        if (active && manual) setRetrying(false)
      }
    }

    retryRef.current = () => { void checkWorkspace(true) }
    void checkWorkspace()
    return () => {
      active = false
      retryRef.current = null
      clearTimeout(timer)
      setNotebookBackend('')
      queryClient.clear()
    }
  }, [scope, shell, onSessionInvalidated])

  if (startupError) return (
    <main className="grid min-h-screen place-items-center p-8">
      <section className="max-w-lg space-y-4">
        <p role="alert" className="break-words">{startupError}</p>
        <Button disabled={retrying} onClick={() => retryRef.current?.()}>
          {t('common.retry')}
        </Button>
      </section>
    </main>
  )
  if (!ready) return <p role="status" className="p-6">{t('common.loading')}</p>
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      {probeError && (
        <aside role="alert" className="shrink-0 flex items-center justify-between gap-3 border-b bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <p className="min-w-0 break-words">{probeError}</p>
          <Button size="sm" variant="outline" disabled={retrying} onClick={() => retryRef.current?.()}>
            {t('common.retry')}
          </Button>
        </aside>
      )}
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
