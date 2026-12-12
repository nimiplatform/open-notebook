import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { NimiAppScope } from '@nimiplatform/app-shell'
import { MissingModelAction } from './ModelAction'
import { WebWorkspaceScope } from './WebWorkspaceScope'

it('opens transcription and ignores late and unrelated slot results', async () => {
  const openCenter = vi.fn()
  const shell = document.body.appendChild(Object.assign(document.createElement('nimi-shell'), { openCenter }))
  const first = Promise.withResolvers<unknown>()
  const get = vi.fn()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({ effectiveSelections: [] })
    .mockResolvedValueOnce({ effectiveSelections: [{ capabilityContract: 'audio.transcribe', state: 'ready' }] })
  const controller = new AbortController()
  const scope = { signal: controller.signal, viewKey: 'upload', client: { aiConfig: { get } } } as unknown as NimiAppScope
  const { unmount } = render(
    <WebWorkspaceScope.Provider value={scope}>
      <MissingModelAction slotId="transcribe" />
    </WebWorkspaceScope.Provider>,
  )
  const changed = (slotId: string) => fireEvent(shell, new CustomEvent('nimi:slot-change', { detail: { slotId } }))
  try {
    await waitFor(() => expect(get).toHaveBeenCalledWith({ slotId: 'transcribe' }))
    changed('speech')
    expect(get).toHaveBeenCalledTimes(1)
    changed('transcribe')
    const button = await screen.findByRole('button', { name: 'nimi.chooseTranscription' })
    first.resolve({ effectiveSelections: [{ capabilityContract: 'audio.transcribe', state: 'ready' }] })
    fireEvent.click(button)
    expect(openCenter).toHaveBeenCalledWith({ section: 'models', slotId: 'transcribe' })
    changed('transcribe')
    await waitFor(() => expect(button).not.toBeInTheDocument())
    expect(get).toHaveBeenCalledTimes(3)
  } finally {
    unmount()
    controller.abort()
    shell.remove()
  }
})
