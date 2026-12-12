import { act, render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useThemeStore } from '@/lib/stores/theme-store'
import { ThemeProvider } from './ThemeProvider'

it('keeps Nimi Center in sync with the selected and system color schemes', () => {
  const media = Object.assign(new EventTarget(), { matches: true })
  vi.stubGlobal('matchMedia', () => media)
  const root = document.documentElement
  const { unmount } = render(<ThemeProvider>Notebook</ThemeProvider>)
  try {
    expect(root.dataset.nimiScheme).toBe('dark')
    media.matches = false
    act(() => media.dispatchEvent(new Event('change')))
    expect(root.dataset.nimiScheme).toBe('light')
    act(() => useThemeStore.getState().setTheme('dark'))
    act(() => media.dispatchEvent(new Event('change')))
    expect(root.dataset.nimiScheme).toBe('dark')
    expect(root.classList.contains('dark')).toBe(true)
  } finally {
    unmount()
    useThemeStore.getState().setTheme('system')
    vi.unstubAllGlobals()
  }
})
