import { StrictMode } from 'react'
import { act, render, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

const { waitForNimiShell, bindNotebookWebScope, setNotebookBackend } = vi.hoisted(() => ({
  waitForNimiShell: vi.fn(),
  bindNotebookWebScope: vi.fn(),
  setNotebookBackend: vi.fn(),
}))

vi.mock('@nimiplatform/app-shell', () => ({ waitForNimiShell }))
vi.mock('@/lib/hooks/use-translation', () => ({ useTranslation: () => ({ language: 'en', t: (key: string) => key }) }))
vi.mock('@/lib/nimi/web-transport', () => ({ bindNotebookWebScope }))
vi.mock('@/lib/nimi/client', () => ({ setNotebookBackend }))

afterEach(() => { cleanup(); vi.resetAllMocks() })

it('binds the host-injected app-shell scope and mounts workspace children over DC2 pc-app-tunnel', async () => {
  const listeners = new Map<string, Set<EventListener>>()
  const scope = { viewKey: 'scope-a', signal: new AbortController().signal, client: {} }
  const fakeShell = {
    scope,
    snapshot: {
      identity: { status: 'signed-in', viewKey: 'id-a', user: { accountId: 'acc-a' } },
      webView: { viewKey: 'id-a' },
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

  const { NimiWebBoundary } = await import('./NimiWebBoundary')
  const { container } = render(<StrictMode><NimiWebBoundary><div>Notebook<input aria-label="draft" /></div></NimiWebBoundary></StrictMode>)

  await waitFor(() => expect(screen.getByText('Notebook')).toBeInTheDocument())
  expect(bindNotebookWebScope).toHaveBeenCalledWith(scope)
  expect(setNotebookBackend).toHaveBeenCalledWith(window.location.origin)
  expect(container.querySelector('nimi-model-pill, nimi-status-pill')).toBeNull()
  fireEvent.change(screen.getByLabelText('draft'), { target: { value: 'Unsaved question' } })
  const emit = (type: string) => act(() => listeners.get(type)?.forEach(fn => fn(new Event(type))))
  Object.assign(fakeShell, { scope: null })
  emit('nimi:scope-change')
  expect(bindNotebookWebScope).toHaveBeenLastCalledWith(null)
  expect(screen.getByLabelText('draft')).toHaveValue('Unsaved question')
  fakeShell.scope = scope
  emit('nimi:scope-change')
  expect(screen.getByLabelText('draft')).toHaveValue('Unsaved question')
  emit('nimi:revoked')
  expect(screen.queryByLabelText('draft')).toBeNull()
  expect(setNotebookBackend).toHaveBeenLastCalledWith('')
})
