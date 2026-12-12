import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NimiBoundary } from './NimiBoundary'

const { waitForShell, invoke, mount } = vi.hoisted(() => ({
  waitForShell: vi.fn(),
  invoke: vi.fn(),
  mount: vi.fn(),
}))

vi.mock('@nimiplatform/app-shell', () => ({ waitForNimiShell: waitForShell }))
vi.mock('@nimiplatform/app-shell/runtime', () => ({
  invokeShell: invoke,
  ensureNimiShellMounted: mount,
}))
vi.mock('@/lib/nimi/client', () => ({
  setNotebookBackend: vi.fn(),
}))

describe('Nimi workspace startup', () => {
  let shell: EventTarget & { scope: { viewKey: string; signal: AbortSignal } | null }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.resetAllMocks()
    shell = Object.assign(new EventTarget(), {
      scope: { viewKey: 'local', signal: new AbortController().signal },
    })
    waitForShell.mockResolvedValue(shell)
  })
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it('preserves the serialized Host failure without launching a second worker', async () => {
    invoke.mockRejectedValue({ message: 'Notebook process exited: UTF-8 input required', reasonCode: 'host-internal-error' })
    render(<NimiBoundary><div>Notebook workspace</div></NimiBoundary>)
    await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
    expect(screen.getByRole('alert')).toHaveTextContent('Notebook process exited: UTF-8 input required')
    expect(invoke).toHaveBeenCalledTimes(1)
  })

  it('does not restart a failed backend until the user retries', async () => {
    invoke.mockRejectedValue(new Error('Notebook backend failed'))
    render(<NimiBoundary><div>Notebook workspace</div></NimiBoundary>)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByRole('alert')).toHaveTextContent('Notebook backend failed')
    expect(screen.queryByText('nimi.connect')).not.toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
    expect(invoke).toHaveBeenCalledTimes(1)

    invoke.mockResolvedValue({ apiUrl: 'http://127.0.0.1:12345' })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'common.retry' })) })
    expect(invoke).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Notebook workspace')).toBeInTheDocument()
  })

  it('does not start the workspace before Nimi authorization is bound', async () => {
    const authorized = shell.scope
    shell.scope = null
    invoke.mockResolvedValue({ apiUrl: 'http://127.0.0.1:12345' })
    render(<NimiBoundary><div>Notebook workspace</div></NimiBoundary>)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(invoke).not.toHaveBeenCalled()
    expect(screen.getByText('nimi.connect')).toBeInTheDocument()
    await act(async () => {
      shell.scope = authorized
      shell.dispatchEvent(new Event('nimi:scope-change'))
    })
    expect(screen.getByText('Notebook workspace')).toBeInTheDocument()
    await act(async () => {
      shell.scope = null
      shell.dispatchEvent(new Event('nimi:revoked'))
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(screen.queryByText('Notebook workspace')).toBeNull()
    expect(invoke).toHaveBeenCalledTimes(1)
  })
})
