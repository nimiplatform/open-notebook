'use client'

import { useEffect } from 'react'

export const OPEN_NOTEBOOK_AI_SLOTS = [
  {
    slotId: 'main',
    capabilityContract: 'text.generate',
    label: 'Research & Analysis',
    description: 'Primary model for source-grounded Q&A, transformations, figure reading, and podcast scripting.',
    required: true,
  },
  {
    slotId: 'embed',
    capabilityContract: 'text.embed',
    label: 'Semantic Search Embeddings',
    description: 'Optional embedding model for semantic search and source retrieval across notebooks.',
    required: false,
  },
  {
    slotId: 'transcribe',
    capabilityContract: 'audio.transcribe',
    label: 'Audio Transcription',
    description: 'Optional speech-to-text model for transcribing uploaded audio and video sources.',
    required: false,
  },
  {
    slotId: 'speech',
    capabilityContract: 'audio.synthesize',
    label: 'Podcast Narration',
    description: 'Optional speech synthesis model and voices for generating multi-speaker research podcasts.',
    required: false,
  },
] as const

const DESKTOP_BOOTSTRAP = {
  appId: 'io.github.nimiplatform.open-notebook',
  slug: 'open-notebook',
  displayName: 'Open Notebook',
  description: 'Privacy-first research workspace for organizing documents, web pages, and notes, asking grounded questions with clickable citations, and turning sources into multi-speaker podcasts via Nimi AI.',
  surfaceTone: 'auto',
  accessMode: 'auth-required',
  carrier: 'native',
  aiSlots: OPEN_NOTEBOOK_AI_SLOTS,
} as const

export function DesktopShellMount() {
  useEffect(() => {
    if (typeof document === 'undefined') return
    if (!document.getElementById('nimi-shell-bootstrap')) {
      const script = document.createElement('script')
      script.type = 'application/json'
      script.id = 'nimi-shell-bootstrap'
      script.textContent = JSON.stringify(DESKTOP_BOOTSTRAP)
      document.head.appendChild(script)
    }
    let cancelled = false
    void import('@nimiplatform/app-shell/runtime').then(({ ensureNimiShellMounted }) => {
      if (!cancelled) {
        ensureNimiShellMounted(document)
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  return null
}
