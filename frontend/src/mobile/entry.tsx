import { lazy, Suspense, useEffect, useState, useSyncExternalStore, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import {
  createMobileNimiAppSession,
  ensureNimiShellMounted,
  type NimiAppScope,
  type NimiAppSessionSnapshot,
  type NimiShellElement,
} from '@nimiplatform/app-shell/mobile'
import { ErrorBoundary } from '@/components/common/ErrorBoundary'
import { ThemeProvider } from '@/components/providers/ThemeProvider'
import { QueryProvider } from '@/components/providers/QueryProvider'
import { I18nProvider } from '@/components/providers/I18nProvider'
import { ConnectionGuard } from '@/components/common/ConnectionGuard'
import { Toaster } from '@/components/ui/sonner'
import { Button } from '@/components/ui/button'
import { useTranslation } from '@/lib/hooks/use-translation'
import DashboardLayout from '@/app/(dashboard)/layout'
import { OPEN_NOTEBOOK_AI_SLOTS } from '@/components/nimi/DesktopShellMount'
import { WebWorkspaceScope } from '@/components/nimi/WebWorkspaceScope'
import { bindNotebookWebScope } from '@/lib/nimi/web-transport'
import { setNotebookBackend } from '@/lib/nimi/client'
import { queryClient } from '@/lib/api/query-client'
import { NOTEBOOK_ROUTES } from '../../../src-electron/notebook-contract'
import { NotebookMobileState, resolveMobileTarget } from './state'
import { saveAndroidFile } from './save'
import { bindMobileDocument, mobileServices, setMobileDrafts } from './bridge'
import { RouteParameters, useRoute, useRouter, mobilePath } from './navigation'
import './mobile.css'

function buildTunnelRoutes() {
  const byPath = new Map<string, string[]>()
  for (const entry of NOTEBOOK_ROUTES) {
    const tunnelPath = `/api${entry.path.replace(/\{(\w+)\}/g, ':$1')}`
    const methods = byPath.get(tunnelPath) ?? []
    if (!methods.includes(entry.method)) methods.push(entry.method)
    byPath.set(tunnelPath, methods)
  }
  return Array.from(byPath.entries(), ([routePath, methods]) => ({
    path: routePath,
    methods,
    kind: 'http' as const,
  }))
}

function mountMobileShell(): NimiShellElement {
  const tunnelRoutes = buildTunnelRoutes()
  if (!document.getElementById('nimi-shell-bootstrap')) {
    const script = document.createElement('script')
    script.type = 'application/json'
    script.id = 'nimi-shell-bootstrap'
    script.textContent = JSON.stringify({
      appId: 'io.github.nimiplatform.open-notebook',
      slug: 'open-notebook',
      displayName: 'Open Notebook',
      description: 'Open the research notebooks on your PC, collect sources, and check answers against their citations.',
      surfaceTone: 'auto',
      accessMode: 'auth-required',
      carrier: 'mobile',
      aiSlots: OPEN_NOTEBOOK_AI_SLOTS,
      remoteAccess: {
        mode: 'pc-app-tunnel',
        routes: tunnelRoutes,
      },
    })
    document.head.appendChild(script)
  }
  const shell = ensureNimiShellMounted(document)
  if (!shell) throw new Error('NOTEBOOK_MOBILE_SHELL_UNAVAILABLE')
  const session = createMobileNimiAppSession({
    ...__NOTEBOOK_MOBILE_CONFIG__,
    enableTunnel: true,
    remoteAccess: {
      mode: 'pc-app-tunnel',
      routes: tunnelRoutes,
    },
  })
  shell.attachSession(session, { autoStart: true })
  return shell
}

const shell = mountMobileShell()

// Use the original client pages. New server imports fail the mobile build.
const pages = Object.entries(
  import.meta.glob('../app/(dashboard)/**/page.tsx') as Record<string, () => Promise<{ default: ComponentType }>>,
)
  .filter(([key]) => !key.endsWith('(dashboard)/page.tsx'))
  .map(([key, load]) => {
    const path = key.slice('../app/(dashboard)'.length, -'/page.tsx'.length)
    const names = Array.from(path.matchAll(/\[([^\]]+)\]/g), match => match[1])
    return { expression: new RegExp('^' + path.replace(/\[[^\]]+\]/g, '([^/]+)') + '/?$'), names, Page: lazy(load) }
  })

function Routes() {
  const path = useRoute()
  const router = useRouter()
  const { t } = useTranslation()
  useEffect(() => { mobileServices()?.navigate(path) }, [path])
  const selected = pages.find(page => page.expression.test(path.split('?')[0]))
  if (!selected) {
    return (
      <main className="p-6">
        <p>{t('common.error')}</p>
        <Button onClick={() => router.replace('/notebooks')}>{t('navigation.notebooks')}</Button>
      </main>
    )
  }
  const match = selected.expression.exec(path.split('?')[0])!
  const params = Object.fromEntries(selected.names.map((name, index) => [name, decodeURIComponent(match[index + 1])]))
  return (
    <RouteParameters values={params}>
      <Suspense fallback={<p className="p-6" role="status">{t('common.loading')}</p>}>
        <selected.Page />
      </Suspense>
    </RouteParameters>
  )
}

function IdentityWorkspace({
  identity,
  scope,
}: {
  identity: Extract<NimiAppSessionSnapshot['identity'], { status: 'signed-in' }>
  scope: NimiAppScope | null
}) {
  const { t } = useTranslation()
  const [picker] = useState(() => ({ node: null as HTMLInputElement | null }))
  const [state] = useState(
    () =>
      new NotebookMobileState(identity.signal, intent => {
        if (!picker.node) throw new Error('NOTEBOOK_FILE_INPUT_UNAVAILABLE')
        picker.node.accept = intent.accept
        picker.node.multiple = intent.multiple
        picker.node.click()
      }),
  )
  const [saved, setSaved] = useState<{ kind: string; name?: string; error?: string }>()
  const [save] = useState(() => async (blob: Blob, name: string, signal: AbortSignal) => {
    setSaved({ kind: 'saving', name })
    try {
      const result = await saveAndroidFile(blob, name, signal)
      if (!identity.signal.aborted) {
        setSaved({ kind: result.canceled ? 'canceled' : 'saved', name: result.destinationName })
      }
      return result
    } catch (error) {
      if (!identity.signal.aborted) setSaved({ kind: 'error', name, error: String(error) })
      throw error
    }
  })

  const identityAccountId = identity.user?.accountId
  const identityViewKey = identity.viewKey

  useEffect(() => {
    bindNotebookWebScope(scope)
    if (!scope) {
      bindMobileDocument(undefined, null)
      return
    }
    const services = {
      ready: (target: string) => {
        if (scope.signal.aborted) throw new Error('NOTEBOOK_SESSION_ENDED')
        return state.bind({ target, view: scope.viewKey, signal: scope.signal })
      },
      navigate: (path: string) => { if (!scope.signal.aborted) state.navigate(path, scope.viewKey) },
      draft: (key: string, value: Parameters<NotebookMobileState['draft']>[1]) => {
        if (!scope.signal.aborted) state.draft(key, value, scope.viewKey)
      },
      input: (key: string, deliver?: (files: File[]) => void) => {
        if (!scope.signal.aborted) state.input(key, deliver, scope.viewKey)
      },
      choose: (intent: Parameters<NotebookMobileState['choose']>[0]) => {
        if (!scope.signal.aborted) state.choose(intent, scope.viewKey)
      },
      save: (blob: Blob, name: string) => {
        if (scope.signal.aborted) throw new Error('NOTEBOOK_SESSION_ENDED')
        return save(blob, name, scope.signal)
      },
      failed: () => undefined,
    }
    bindMobileDocument(services, scope)
    const target = resolveMobileTarget(
      { viewKey: identityViewKey, user: identityAccountId ? { accountId: identityAccountId } : null },
      scope,
    )
    const initial = services.ready(target)
    setMobileDrafts(initial.drafts)
    history.replaceState(null, '', '#' + mobilePath(initial.route))
    setNotebookBackend(window.location.origin)
  }, [identityAccountId, identityViewKey, scope, state, save])

  useSyncExternalStore(state.subscribe, state.getRevision)
  const selection = state.selection

  return (
    <>
      <input
        ref={node => { picker.node = node }}
        hidden
        type="file"
        aria-label={t('sources.uploadFile')}
        onChange={event => {
          const files = Array.from(event.currentTarget.files || [])
          event.currentTarget.value = ''
          state.selected(files)
        }}
      />
      {selection && (
        <section className="notebook-mobile-notice" aria-live="polite">
          <strong>{selection.files.map(file => file.name).join(', ')}</strong>
          <p>{t('nimi.mobileFiles')}</p>
          <div>
            <Button disabled={!state.canDeliver()} onClick={() => state.deliver()}>{t('nimi.mobileContinue')}</Button>
            <Button variant="outline" onClick={() => state.discard()}>{t('common.cancel')}</Button>
          </div>
        </section>
      )}
      {saved && (
        <p className="notebook-mobile-notice" role="status">
          {saved.kind === 'error'
            ? saved.error
            : saved.kind === 'saving'
              ? t('nimi.mobileSaving', { name: saved.name })
              : saved.kind === 'saved'
                ? (saved.name ? t('nimi.mobileSaved', { name: saved.name }) : t('nimi.mobileSavedUnnamed'))
                : t('nimi.mobileCanceled')}
        </p>
      )}
      {scope ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <WebWorkspaceScope.Provider value={scope}>
            <ConnectionGuard>
              <DashboardLayout>
                <Routes />
              </DashboardLayout>
              <Toaster />
            </ConnectionGuard>
          </WebWorkspaceScope.Provider>
        </div>
      ) : (
        <main className="p-6 space-y-4">
          <h1>{t('nimi.webWorkspace')}</h1>
          <p role="status">{t('nimi.mobileConnect')}</p>
        </main>
      )}
    </>
  )
}

function App() {
  const { t } = useTranslation()
  const [snapshot, setSnapshot] = useState(() => shell.snapshot)
  const [scope, setScope] = useState<NimiAppScope | null>(() => shell.scope)

  useEffect(() => {
    let boundIdentity: string | null = null
    const sync = () => {
      const nextSnapshot = shell.snapshot
      const nextIdentity = nextSnapshot.identity.status === 'signed-in' ? nextSnapshot.identity.viewKey : null
      if (boundIdentity && boundIdentity !== nextIdentity) {
        queryClient.clear()
        setNotebookBackend('')
      }
      boundIdentity = nextIdentity
      setSnapshot(nextSnapshot)
      setScope(shell.scope)
    }
    sync()
    shell.addEventListener('nimi:state-change', sync)
    shell.addEventListener('nimi:scope-change', sync)
    return () => {
      shell.removeEventListener('nimi:state-change', sync)
      shell.removeEventListener('nimi:scope-change', sync)
    }
  }, [])

  const identity = snapshot.identity.status === 'signed-in' ? snapshot.identity : null

  return (
    <div className="notebook-mobile-shell">
      <header>
        <strong>{t('common.appName')}</strong>
        <div className="flex items-center gap-2">
          <nimi-model-pill slot-id="main" />
          <nimi-status-pill variant="pill" align="end" />
        </div>
      </header>
      {identity ? (
        <IdentityWorkspace key={identity.viewKey} identity={identity} scope={scope} />
      ) : (
        <main className="p-6 space-y-4">
          <h1>{t('nimi.webWorkspace')}</h1>
          <p role="status">{t('nimi.mobileConnect')}</p>
        </main>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <ThemeProvider>
      <QueryProvider>
        <I18nProvider>
          <App />
        </I18nProvider>
      </QueryProvider>
    </ThemeProvider>
  </ErrorBoundary>,
)
