'use client'

import { Button } from '@/components/ui/button'
import { openNotebookModel, useNotebookModel, type NotebookSlot } from '@/lib/hooks/use-notebook-slot'
import { useTranslation } from '@/lib/hooks/use-translation'

const labels = {
  main: 'nimi.chooseWriting',
  embed: 'nimi.chooseEmbedding',
  transcribe: 'nimi.chooseTranscription',
  speech: 'nimi.chooseSpeech',
} as const

export function ModelAction({ slotId }: { slotId: NotebookSlot }) {
  const { t } = useTranslation()
  return (
    <Button type="button" variant="outline" size="sm" onClick={() => openNotebookModel(slotId)}>
      {t(labels[slotId])}
    </Button>
  )
}

export function MissingModelAction({ slotId }: { slotId: NotebookSlot }) {
  const { unavailable } = useNotebookModel(slotId)
  return unavailable ? <ModelAction slotId={slotId} /> : null
}
