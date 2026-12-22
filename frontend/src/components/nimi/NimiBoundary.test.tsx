import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { queryClient } from '@/lib/api/query-client'
import { NimiBoundary } from './NimiBoundary'

const { waitForShell, invoke, mount, setBackend } = vi.hoisted(() => ({
  waitForShell: vi.fn(),
  invoke: vi.fn(),
  mount: vi.fn(),
  setBackend: vi.fn(),
}))

vi.mock('@nimiplatform/app-shell', () => ({ waitForNimiShell: waitForShell }))
vi.mock('@nimiplatform/app-shell/runtime', () => ({
  invokeShell: invoke,
  ensureNimiShellMounted: mount,
}))
vi.mock('@/lib/nimi/client', () => ({
  setNotebookBackend: setBackend,
}))

type MockScope = { viewKey: string; signal: AbortSignal }
type MockShell = EventTarget & {
  scope: MockScope | null
  snapshot: { revoked: boolean; view: { viewKey: string; scope: MockScope } | null }
  session?: { recheck: ReturnType<typeof vi.fn> }
}

describe('Nimi workspace startup', () => {
  let scopeController: AbortController
  let shell: MockShell

  beforeEach(() => {
    vi.useFakeTimers()
    vi.resetAllMocks()
    scopeController = new AbortController()
    shell = Object.assign(new EventTarget(), {
      scope: { viewKey: 'local', signal: scopeController.signal },
      snapshot: { revoked: false, view: null },
    })
    Object.defineProperty(shell, 'snapshot', {
      get: () => ({ revoked: false, view: shell.scope && { viewKey: shell.scope.viewKey, scope: shell.scope } }),
      configurable: true,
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

  it('keeps mounted workspace inputs intact on transient probe failure while authorization stays valid and recovers cleanly', async () => {
    const recheck = vi.fn().mockResolvedValue(undefined)
    shell.session = { recheck }
    const clearSpy = vi.spyOn(queryClient, 'clear')

    invoke.mockResolvedValueOnce({ apiUrl: 'http://127.0.0.1:12345' })
    render(
      <NimiBoundary>
        <div>
          <input aria-label="Unsaved note draft" />
        </div>
      </NimiBoundary>,
    )
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    const input = screen.getByLabelText('Unsaved note draft')
    fireEvent.change(input, { target: { value: 'Unsaved research notes' } })
    expect(input).toHaveValue('Unsaved research notes')

    // 5-second periodic probe fails transiently while Nimi auth remains valid
    invoke.mockRejectedValueOnce({ message: 'Local backend health check timed out', reasonCode: 'host-internal-error' })
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })

    expect(recheck).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('Unsaved note draft')).toBe(input)
    expect(screen.getByLabelText('Unsaved note draft')).toHaveValue('Unsaved research notes')
    expect(screen.getByRole('alert')).toHaveTextContent('Local backend health check timed out')
    expect(clearSpy).not.toHaveBeenCalled()
    expect(setBackend).not.toHaveBeenCalledWith('')

    // Recovers automatically on next periodic probe without remounting
    invoke.mockResolvedValueOnce({ apiUrl: 'http://127.0.0.1:12346' })
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })

    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByLabelText('Unsaved note draft')).toBe(input)
    expect(screen.getByLabelText('Unsaved note draft')).toHaveValue('Unsaved research notes')
    expect(setBackend).toHaveBeenLastCalledWith('http://127.0.0.1:12346')

    // Also supports explicit inline Retry button without unmounting
    invoke.mockRejectedValueOnce(new Error('Temporary probe blip'))
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(screen.getByRole('alert')).toHaveTextContent('Temporary probe blip')

    invoke.mockResolvedValueOnce({ apiUrl: 'http://127.0.0.1:12347' })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'common.retry' })) })

    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByLabelText('Unsaved note draft')).toBe(input)
    expect(screen.getByLabelText('Unsaved note draft')).toHaveValue('Unsaved research notes')
    expect(clearSpy).not.toHaveBeenCalled()
    clearSpy.mockRestore()
  })

  it('immediately unmounts the workspace on protected session invalidation error during periodic probe', async () => {
    invoke.mockResolvedValueOnce({ apiUrl: 'http://127.0.0.1:12345' })
    render(
      <NimiBoundary>
        <input aria-label="Protected draft" />
      </NimiBoundary>,
    )
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    fireEvent.change(screen.getByLabelText('Protected draft'), { target: { value: 'Secret account text' } })

    invoke.mockRejectedValueOnce({ message: 'Session invalidated', reasonCode: 'session-invalid' })
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })

    expect(screen.queryByLabelText('Protected draft')).toBeNull()
    expect(screen.getByText('nimi.connect')).toBeInTheDocument()
    expect(setBackend).toHaveBeenLastCalledWith('')
  })

  it('immediately unmounts when recheck observes lost session, scope aborts, or account switches', async () => {
    const recheck = vi.fn().mockImplementation(async () => {
      scopeController.abort()
      shell.scope = null
      shell.dispatchEvent(new Event('nimi:scope-change'))
    })
    shell.session = { recheck }

    invoke.mockResolvedValueOnce({ apiUrl: 'http://127.0.0.1:12345' })
    render(
      <NimiBoundary>
        <input aria-label="Account draft" />
      </NimiBoundary>,
    )
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    fireEvent.change(screen.getByLabelText('Account draft'), { target: { value: 'Account A draft' } })

    // Generic probe failure triggers recheck, which discovers runtime restart / revocation
    invoke.mockRejectedValueOnce(new Error('Notebook worker stopped'))
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })

    expect(recheck).toHaveBeenCalledTimes(1)
    expect(screen.queryByLabelText('Account draft')).toBeNull()
    expect(screen.getByText('nimi.connect')).toBeInTheDocument()

    // Rebind Account B, then switch to Account C -> old workspace must unmount and remount clean
    const controllerB = new AbortController()
    shell.session = { recheck: vi.fn().mockResolvedValue(undefined) }
    invoke.mockResolvedValue({ apiUrl: 'http://127.0.0.1:22222' })
    await act(async () => {
      shell.scope = { viewKey: 'account-b', signal: controllerB.signal }
      shell.dispatchEvent(new Event('nimi:scope-change'))
    })
    fireEvent.change(screen.getByLabelText('Account draft'), { target: { value: 'Account B draft' } })
    expect(screen.getByLabelText('Account draft')).toHaveValue('Account B draft')

    const controllerC = new AbortController()
    await act(async () => {
      shell.scope = { viewKey: 'account-c', signal: controllerC.signal }
      shell.dispatchEvent(new Event('nimi:scope-change'))
    })
    expect(screen.getByLabelText('Account draft')).toHaveValue('')

    // Direct scope.signal abort immediately unmounts the workspace even without an event
    await act(async () => { controllerC.abort() })
    expect(screen.queryByLabelText('Account draft')).toBeNull()
    expect(screen.getByText('nimi.connect')).toBeInTheDocument()
  })
})
