import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

export type Theme = 'light' | 'dark' | 'system'

export function applyTheme(value: 'light' | 'dark') {
  const root = window.document.documentElement
  root.classList.remove('light', 'dark')
  root.classList.add(value)
  root.dataset.theme = value
  root.dataset.nimiScheme = value
}

interface ThemeState {
  theme: Theme
  hasHydrated: boolean
  setTheme: (theme: Theme) => void
  setHasHydrated: (state: boolean) => void
  getSystemTheme: () => 'light' | 'dark'
  getEffectiveTheme: () => 'light' | 'dark'
}

const themeStorage = createJSONStorage<Pick<ThemeState, 'theme'>>(() => window.localStorage)

export const useThemeStore = create<ThemeState>()(
  persist(
    (set, get) => ({
      theme: 'system',
      hasHydrated: !themeStorage,

      setHasHydrated: (state: boolean) => {
        set({ hasHydrated: state })
      },
      
      setTheme: (theme: Theme) => {
        set({ theme })
        
        // Apply theme to document immediately
        if (typeof window !== 'undefined') {
          applyTheme(get().getEffectiveTheme())
        }
      },
      
      getSystemTheme: () => {
        if (typeof window !== 'undefined') {
          return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
        }
        return 'light'
      },
      
      getEffectiveTheme: () => {
        const { theme } = get()
        return theme === 'system' ? get().getSystemTheme() : theme
      }
    }),
    {
      name: 'theme-storage',
      storage: themeStorage,
      partialize: (state) => ({ theme: state.theme }),
      onRehydrateStorage: (state) => () => {
        state.setHasHydrated(true)
      }
    }
  )
)

// Hook for components to use theme
export function useTheme() {
  const { theme, hasHydrated, setTheme, getEffectiveTheme } = useThemeStore()
  
  return {
    theme,
    hasHydrated,
    setTheme,
    effectiveTheme: getEffectiveTheme(),
    isDark: getEffectiveTheme() === 'dark'
  }
}
