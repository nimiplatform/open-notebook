import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NimiAppScope } from '@nimiplatform/app-shell'

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('NEXT_PUBLIC_NIMI_WEB', '1')
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function setup() {
  const transport = await import('./web-transport')
  const controller = new AbortController()
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  }))
  vi.stubGlobal('fetch', fetchMock)
  const scope = {
    client: {
      aiConfig: {
        listOptions: vi.fn(async () => ({
          kind: 'preset-voices',
          options: [{ voiceId: 'voice-1', name: 'Studio Voice' }],
        })),
      },
    },
    signal: controller.signal,
    viewKey: 'scope-a',
  } as unknown as NimiAppScope
  transport.bindNotebookWebScope(scope)
  return { transport, controller, fetchMock, scope }
}

describe('Notebook Web DC2 tunnel transport', () => {
  it('forwards same-origin /api requests to window.fetch with JSON content-type and active scope signal', async () => {
    const { transport, fetchMock } = await setup()
    const response = await transport.notebookFetch(`${location.origin}/api/chat/execute`, {
      method: 'POST',
      body: JSON.stringify({ message: '资料' }),
    })
    expect(await response.json()).toEqual({ ok: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(`${location.origin}/api/chat/execute`)
    expect(new Headers(init.headers).get('content-type')).toBe('application/json')
  })

  it('rejects arbitrary non-same-origin URLs and aborts once the scope ends', async () => {
    const { transport, controller, fetchMock } = await setup()
    await expect(transport.notebookFetch('http://127.0.0.1:8000/api/notes')).rejects.toThrow('NOTEBOOK_OPERATION_UNAVAILABLE')
    controller.abort()
    await expect(transport.notebookFetch(`${location.origin}/api/notes`)).rejects.toThrow('NOTEBOOK_SESSION_ENDED')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('lists podcast preset voices from the current speech selection', async () => {
    const { transport, scope } = await setup()
    const voices = await transport.notebookVoices(scope)
    expect(voices).toEqual([{ voiceId: 'voice-1', name: 'Studio Voice' }])
    expect(scope.client.aiConfig.listOptions).toHaveBeenCalledWith({ kind: 'preset-voices', slotId: 'speech' })
  })
})
