import { render, screen, waitFor } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import ModelsPage from './page'

vi.mock('@/components/layout/AppShell', () => ({ AppShell: ({ children }: { children: React.ReactNode }) => children }))
vi.mock('@nimiplatform/app-shell', () => ({ getNimiShell: () => null }))
vi.mock('@/lib/nimi/client', () => ({
  getNimiClient: () => ({
    aiConfig: {
      get: async () => { throw new Error('session-invalid') },
    },
  }),
}))

describe('Nimi Models', () => {
  it('reports unavailable protected configuration and renders declared slot pills without a provider fallback', async () => {
    const { container } = render(<ModelsPage />)
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('session-invalid'))
    expect(screen.queryByLabelText(/api key/i)).not.toBeInTheDocument()
    const slotIds = Array.from(container.querySelectorAll('nimi-model-pill')).map((el) => el.getAttribute('slot-id'))
    expect(slotIds).toEqual(['main', 'embed', 'transcribe', 'speech'])
  })
})
