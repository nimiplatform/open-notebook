import { useContext, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getNimiShell, type NimiAppScope, type NimiShellEvents } from '@nimiplatform/app-shell'
import { WebWorkspaceScope } from '@/components/nimi/WebWorkspaceScope'
import { notebookVoices } from '@/lib/nimi/web-transport'
import { queryClient } from '@/lib/api/query-client'

const contracts = {
  main: 'text.generate', embed: 'text.embed', transcribe: 'audio.transcribe', speech: 'audio.synthesize',
}
export type NotebookSlot = keyof typeof contracts

export function openNotebookModel(slotId: NotebookSlot) {
  getNimiShell()?.openCenter({ section: 'models', slotId })
}

// The notebook's saved model records name tasks. The active shell owns the
// current choice, which can change while a draft or speaker profile is open.
function useSlotQuery<T>(
  slotId: NotebookSlot,
  read: (scope: NimiAppScope) => Promise<T>,
  enabled = true,
  kind: 'status' | 'voices' = 'status',
) {
  const shell = getNimiShell()
  const webScope = useContext(WebWorkspaceScope)
  const scope = webScope === undefined ? shell?.scope : webScope
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['notebook-slot', scope?.viewKey, slotId, kind],
    queryFn: () => read(scope!),
    enabled: enabled && !!scope,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  }, queryClient)

  useEffect(() => {
    if (!enabled || !scope || !shell) return
    const refresh = ({ detail }: NimiShellEvents['nimi:slot-change']) => {
      if (detail.slotId !== slotId || scope.signal.aborted) return
      // A slot can change before the initial read completes.
      void queryClient.cancelQueries({ queryKey: ['notebook-slot', scope.viewKey, slotId, kind] })
        .then(() => { if (!scope.signal.aborted) void refetch() })
    }
    shell.addEventListener('nimi:slot-change', refresh)
    return () => shell.removeEventListener('nimi:slot-change', refresh)
  }, [enabled, scope, slotId, shell, refetch, kind])

  return { data, isPending, isError, scope, refetch }
}

export function useNotebookModel(slotId: NotebookSlot, enabled = true) {
  const { data, isPending, isError, scope } = useSlotQuery(slotId, async ({ client }) => {
    const snapshot = await client.aiConfig.get({ slotId })
    const contract = contracts[slotId]
    return snapshot.effectiveSelections.some(row => row.capabilityContract === contract && row.state === 'ready')
  }, enabled)
  return {
    offline: scope === null,
    checking: !!scope && isPending,
    unavailable: !!scope && (isError || data === false),
  }
}

export function useNotebookVoices(open: boolean) {
  return useSlotQuery('speech', notebookVoices, open, 'voices')
}
