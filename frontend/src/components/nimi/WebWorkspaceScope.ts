import { createContext } from 'react'
import type { NimiAppScope } from '@nimiplatform/kit/core/app-session'

// undefined identifies a native renderer; null is a retained, disconnected Web view.
export const WebWorkspaceScope = createContext<NimiAppScope | null | undefined>(undefined)
