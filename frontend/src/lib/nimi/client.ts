'use client'
import { getNimiShell, type NimiAppScope } from '@nimiplatform/app-shell'
import type { NimiLocalAppClient } from '@nimiplatform/sdk'

let nativeClient: NimiLocalAppClient | null = null
let backendUrl: string | null = null

export function registerNativeNimiClient(client: NimiLocalAppClient | null) {
  nativeClient = client
}

export function getNimiClient(): NimiAppScope['client'] | NimiLocalAppClient {
  if (nativeClient) return nativeClient
  const shellClient = getNimiShell()?.scope?.client
  if (shellClient) return shellClient
  throw new Error('Nimi client is not ready')
}

export function setNotebookBackend(url: string) {
  backendUrl = url
}

export function notebookBackend() {
  if (!backendUrl) throw new Error('Notebook workspace is not ready')
  return backendUrl
}
