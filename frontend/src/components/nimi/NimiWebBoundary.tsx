'use client'
// @nimi-authority: rule.nimi.platform.ui-design-system.remote-app-session
import { useEffect, useState } from 'react'
import { createWebNimiAppSession, type NimiRemoteAppConfig } from '@nimiplatform/kit/auth/app/web'
import { NimiAppSessionProvider, NimiAppAccessGate, type NimiAppScope } from '@nimiplatform/kit/auth/app'
import { bindNotebookWebScope, connectNotebookWorkspace } from '@/lib/nimi/web-transport'
import { setNotebookBackend } from '@/lib/nimi/client'
import { useTranslation } from '@/lib/hooks/use-translation'
import { WebWorkspaceScope } from './WebWorkspaceScope'
import { queryClient } from '@/lib/api/query-client'
import { Button } from '@/components/ui/button'

const iconUrl = new URL('../../../../assets/app-icon.png', import.meta.url).href

declare const __NIMI_APP_WEB_CONFIG__: NimiRemoteAppConfig | undefined

type Session = ReturnType<typeof createWebNimiAppSession>
let documentSession: Session | null = null
let documentStarted = false
function getDocumentSession() {
  if (documentSession) return documentSession
  const config = typeof __NIMI_APP_WEB_CONFIG__ !== 'undefined'
    ? __NIMI_APP_WEB_CONFIG__
    : (JSON.parse(process.env.NEXT_PUBLIC_NIMI_WEB_CONFIG || '{}') as NimiRemoteAppConfig)
  const active = createWebNimiAppSession(config)
  documentSession = active
  let bound: string | null = null
  active.subscribe(() => {
    const state = active.getSnapshot()
    const identity = state.identity.status === 'signed-in' ? state.identity.viewKey : null
    if (bound && bound !== identity) {
      queryClient.clear()
      setNotebookBackend('')
      window.history.replaceState(null, '', window.location.pathname + '#/notebooks')
    }
    bound = identity
    bindNotebookWebScope(state.runtime.status === 'connected' ? state.runtime.scope : null)
  })
  // Kit owns pagehide disposal. React development effect replay must not
  // consume an OAuth callback twice or dispose the active document session.
  return active
}
export function NimiWebBoundary({ children }: { children: React.ReactNode }) {
  const { language } = useTranslation()
  const [session] = useState(getDocumentSession)
  useEffect(() => {
    if (!documentStarted) { documentStarted = true; void session.start() }
  }, [session])
  return <NimiAppSessionProvider session={session}>
    <NimiAppAccessGate retainWebView title="Open Notebook"
      language={language.startsWith('zh') ? 'zh' : 'en'}
      webApp={{ iconUrl, description: language.startsWith('zh') ? '打开电脑上的研究笔记本，整理资料，并通过引用核实回答。' : 'Open the research notebooks on your PC, collect sources, and check answers against their citations.', introductionUrl: '/apps/open-notebook' }}>
      {view => <NotebookWorkspace scope={view.scope}>{children}</NotebookWorkspace>}
    </NimiAppAccessGate>
  </NimiAppSessionProvider>
}
function NotebookWorkspace({ children, scope }: { children: React.ReactNode; scope: NimiAppScope | null }) {
  const { t } = useTranslation()
  const [providerScope, setProviderScope] = useState<NimiAppScope | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!scope) return
    let live = true
    void connectNotebookWorkspace().then(() => { if (live) { setNotebookBackend(window.location.origin); setProviderScope(scope); setError('') } }, error => { if (live) setError(error instanceof Error ? error.message : String(error)) })
    return () => { live = false }
  }, [attempt, scope])
  const message = error === 'NOTEBOOK_PERMISSION_REQUIRED' ? t('nimi.webPermission') : error === 'NOTEBOOK_PC_APP_UNAVAILABLE' ? t('nimi.webUnavailable') : error
  const retry = () => { setError(''); setAttempt(value => value + 1) }
  if (providerScope) return <WebWorkspaceScope.Provider value={scope === providerScope ? scope : null}>
    {scope && message && <div role="alert" className="flex items-center gap-3 p-3"><span>{message}</span><Button onClick={retry}>{t('common.retry')}</Button></div>}
    {children}
  </WebWorkspaceScope.Provider>
  return <main className="grid flex-1 place-items-center p-6"><section className="max-w-xl space-y-4">
    <h1 className="text-2xl font-semibold">{t('nimi.webWorkspace')}</h1>
    <p>{t('nimi.webConnect')}</p><p className="text-sm text-muted-foreground">{t('nimi.webStorage')}</p>
    {message && <p role="alert" className="break-words text-sm">{message}</p>}
    <Button onClick={retry}>{t('common.retry')}</Button>
  </section></main>
}
