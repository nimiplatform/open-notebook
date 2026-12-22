import { StrictMode } from 'react'
import { act, render, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { queryClient } from '@/lib/api/query-client'

const { waitForNimiShell, bindNotebookWebScope, setNotebookBackend } = vi.hoisted(() => ({
  waitForNimiShell: vi.fn(),
  bindNotebookWebScope: vi.fn(),
  setNotebookBackend: vi.fn(),
}))

vi.mock('@nimiplatform/app-shell', () => ({ waitForNimiShell }))
vi.mock('@/lib/hooks/use-translation', () => ({ useTranslation: () => ({ language: 'en', t: (key: string) => key }) }))
vi.mock('@/lib/nimi/web-transport', () => ({ bindNotebookWebScope }))
vi.mock('@/lib/nimi/client', () => ({ setNotebookBackend }))

afterEach(() => {
  cleanup()
  queryClient.clear()
  vi.resetAllMocks()
})

it('binds the host-injected app-shell scope, retains drafts/citations on transient disconnect, and clears on revocation', async () => {
  const listeners = new Map<string, Set<EventListener>>()
  const scope = { viewKey: 'scope-a', signal: new AbortController().signal, client: {} }
  const fakeShell = {
    scope: scope as typeof scope | null,
    snapshot: {
      identity: { status: 'signed-in', viewKey: 'account-a', user: { accountId: 'acc-a' } },
      runtime: { status: 'connected', scope } as Record<string, unknown>,
      view: { viewKey: 'id-a', scope } as { viewKey: string; scope: typeof scope | null } | null,
      issue: null as { reasonCode: string } | null,
      revoked: false,
    },
    addEventListener: vi.fn((type: string, fn: EventListener) => {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(fn)
    }),
    removeEventListener: vi.fn((type: string, fn: EventListener) => {
      listeners.get(type)?.delete(fn)
    }),
  }
  waitForNimiShell.mockResolvedValue(fakeShell)
  window.history.replaceState(null, '', window.location.pathname + '#/notebooks/nb-42')
  queryClient.setQueryData(['sources', 'src-1'], { id: 'src-1', citation: '18 egrets at west hide' })
  const clearSpy = vi.spyOn(queryClient, 'clear')

  const { NimiWebBoundary } = await import('./NimiWebBoundary')
  const { container } = render(<StrictMode><NimiWebBoundary><div>Notebook<input aria-label="draft" /></div></NimiWebBoundary></StrictMode>)

  await waitFor(() => expect(screen.getByText('Notebook')).toBeInTheDocument())
  expect(bindNotebookWebScope).toHaveBeenCalledWith(scope)
  expect(setNotebookBackend).toHaveBeenCalledWith(window.location.origin)
  expect(container.querySelector('nimi-model-pill, nimi-status-pill')).toBeNull()
  fireEvent.change(screen.getByLabelText('draft'), { target: { value: 'Unsaved question' } })
  const emit = (type: string) => act(() => listeners.get(type)?.forEach(fn => fn(new Event(type))))

  // Transient disconnect while authorized retains drafts, cached citations, and current notebook hash
  fakeShell.scope = null
  fakeShell.snapshot.runtime = { status: 'recovering' }
  fakeShell.snapshot.view = { viewKey: 'id-a', scope: null }
  fakeShell.snapshot.issue = { reasonCode: 'DIRECT_CONNECTION_UNAVAILABLE' }
  emit('nimi:scope-change')
  expect(bindNotebookWebScope).toHaveBeenLastCalledWith(null)
  expect(screen.getByLabelText('draft')).toHaveValue('Unsaved question')
  expect(queryClient.getQueryData(['sources', 'src-1'])).toEqual({ id: 'src-1', citation: '18 egrets at west hide' })
  expect(window.location.hash).toBe('#/notebooks/nb-42')
  expect(clearSpy).not.toHaveBeenCalled()

  // Reconnect resumes same retained view without wiping drafts
  fakeShell.scope = scope
  fakeShell.snapshot.runtime = { status: 'connected', scope }
  fakeShell.snapshot.view = { viewKey: 'id-a', scope }
  fakeShell.snapshot.issue = null
  emit('nimi:scope-change')
  expect(screen.getByLabelText('draft')).toHaveValue('Unsaved question')

  // Revocation immediately clears cached data, unmounts workspace, and resets hash
  fakeShell.snapshot.revoked = true
  fakeShell.snapshot.view = null
  emit('nimi:state-change')
  expect(screen.queryByLabelText('draft')).toBeNull()
  expect(setNotebookBackend).toHaveBeenLastCalledWith('')
  expect(queryClient.getQueryData(['sources', 'src-1'])).toBeUndefined()
  expect(window.location.hash).toBe('#/notebooks')
  clearSpy.mockRestore()
})

it('clears cached data and unmounts on manual disconnect (non-retained)', async () => {
  const listeners = new Map<string, Set<EventListener>>()
  const scope = { viewKey: 'scope-b', signal: new AbortController().signal, client: {} }
  const fakeShell = {
    scope: scope as typeof scope | null,
    snapshot: {
      identity: { status: 'signed-in', viewKey: 'id-b', user: { accountId: 'acc-b' } },
      runtime: { status: 'connected', scope } as Record<string, unknown>,
      view: { viewKey: 'id-b', scope } as { viewKey: string; scope: typeof scope | null } | null,
      issue: null,
      revoked: false,
    },
    addEventListener: vi.fn((type: string, fn: EventListener) => {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(fn)
    }),
    removeEventListener: vi.fn((type: string, fn: EventListener) => {
      listeners.get(type)?.delete(fn)
    }),
  }
  waitForNimiShell.mockResolvedValue(fakeShell)
  queryClient.setQueryData(['notebooks'], [{ id: 'nb-1' }])

  const { NimiWebBoundary } = await import('./NimiWebBoundary')
  render(<NimiWebBoundary><div>Notebook<input aria-label="draft" /></div></NimiWebBoundary>)
  await waitFor(() => expect(screen.getByText('Notebook')).toBeInTheDocument())

  fakeShell.scope = null
  fakeShell.snapshot.runtime = { status: 'disconnected', reason: 'manual-disconnect' }
  fakeShell.snapshot.view = null
  act(() => listeners.get('nimi:scope-change')?.forEach(fn => fn(new Event('nimi:scope-change'))))

  expect(screen.queryByLabelText('draft')).toBeNull()
  expect(setNotebookBackend).toHaveBeenLastCalledWith('')
  expect(queryClient.getQueryData(['notebooks'])).toBeUndefined()
})
