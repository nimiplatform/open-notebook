import type { HTMLAttributes } from 'react'

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'nimi-shell': HTMLAttributes<HTMLElement> & {
        'surface-tone'?: string
        'access-mode'?: string
        'accent-color'?: string
        locale?: string
      }
      'nimi-status-pill': HTMLAttributes<HTMLElement> & {
        variant?: 'pill' | 'compact' | 'icon'
        align?: 'start' | 'end'
      }
      'nimi-model-pill': HTMLAttributes<HTMLElement> & {
        'slot-id': string
        variant?: 'pill' | 'compact'
        size?: 'sm' | 'md'
      }
    }
  }
}
