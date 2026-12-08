'use client'
import { getNimiShell, type NimiAppScope } from '@nimiplatform/app-shell'

export const isNotebookWeb = process.env.NEXT_PUBLIC_NIMI_WEB === '1'

let scope: NimiAppScope | null = null

export function bindNotebookWebScope(value: NimiAppScope | null) {
  scope = value
}

function capturedScope(): NimiAppScope {
  const active = scope ?? getNimiShell()?.scope ?? null
  if (!active || active.signal.aborted) {
    throw new Error('NOTEBOOK_SESSION_ENDED')
  }
  return active
}

export async function connectNotebookWorkspace(): Promise<string> {
  const active = capturedScope()
  return active.viewKey
}

export async function notebookWebVoices(): Promise<readonly { voiceId: string; name: string }[]> {
  const active = capturedScope()
  const result = await active.client.aiConfig.listOptions({
    kind: 'preset-voices',
    slotId: 'speech',
  })
  if (result.kind !== 'preset-voices' || !Array.isArray(result.options)) {
    throw new Error('NOTEBOOK_INVALID_VOICES')
  }
  return result.options.map((voice) => ({
    voiceId: voice.voiceId,
    name: voice.name,
  }))
}

/**
 * Same-origin business API fetch. In Web/Mobile carriers, `@nimiplatform/app-shell`'s
 * preload bridge intercepts same-origin `/api/*` requests and carries them over the
 * DC2 `pc-app-tunnel` to the user's primary PC Open Notebook workspace.
 */
export async function notebookFetch(url: string, options: RequestInit = {}): Promise<Response> {
  if (!isNotebookWeb) return fetch(url, options)
  const active = capturedScope()
  const endpoint = new URL(url, window.location.origin)
  if (endpoint.origin !== window.location.origin || !endpoint.pathname.startsWith('/api/')) {
    throw new Error('NOTEBOOK_OPERATION_UNAVAILABLE')
  }
  const signal = options.signal ? AbortSignal.any([active.signal, options.signal]) : active.signal
  const headers = new Headers(options.headers)
  if (typeof options.body === 'string' && !headers.has('content-type')) {
    headers.set('Content-Type', 'application/json')
  }
  return fetch(endpoint.href, {
    ...options,
    headers,
    signal,
  })
}
