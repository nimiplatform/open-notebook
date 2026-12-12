'use client'
let backendUrl: string | null = null

export function setNotebookBackend(url: string) {
  backendUrl = url
}

export function notebookBackend() {
  if (!backendUrl) throw new Error('Notebook workspace is not ready')
  return backendUrl
}
