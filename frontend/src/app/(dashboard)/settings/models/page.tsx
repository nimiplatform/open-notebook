'use client'
import { useContext, useEffect, useState } from 'react'
import { getNimiShell } from '@nimiplatform/app-shell'
import { WebWorkspaceScope } from '@/components/nimi/WebWorkspaceScope'
import { isNotebookWeb } from '@/lib/nimi/web-transport'
import { getNimiClient } from '@/lib/nimi/client'
import { useTranslation } from '@/lib/hooks/use-translation'
import { AppShell } from '@/components/layout/AppShell'
import { Button } from '@/components/ui/button'

export default function ModelsPage() {
  const { t } = useTranslation()
  const webScope = useContext(WebWorkspaceScope)
  const [error, setError] = useState<string | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)

  useEffect(() => {
    const shell = getNimiShell()
    if (!shell) return
    const onSlotChange = () => setRefreshTick((value) => value + 1)
    shell.addEventListener('nimi:slot-change', onSlotChange)
    return () => shell.removeEventListener('nimi:slot-change', onSlotChange)
  }, [])

  useEffect(() => {
    let live = true
    const check = async () => {
      try {
        const client = isNotebookWeb ? webScope?.client : getNimiClient()
        if (!client) return
        await client.aiConfig.get({ slotId: 'main' })
        if (live) setError(null)
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : String(e))
      }
    }
    void check()
    return () => { live = false }
  }, [webScope, refreshTick])

  const openSlot = (slotId: 'main' | 'embed' | 'transcribe' | 'speech') => {
    const shell = getNimiShell()
    if (!shell) return
    if (slotId === 'embed') shell.openModelDrawer('embed')
    else if (slotId === 'transcribe') shell.openModelDrawer('transcribe')
    else if (slotId === 'speech') shell.openModelDrawer('speech')
    else shell.openModelDrawer('main')
  }

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-4xl space-y-6 overflow-y-auto p-6">
        <header className="space-y-2">
          <h1 className="text-2xl font-semibold">{t('navigation.models')}</h1>
          <p className="text-muted-foreground">{t('nimi.models')}</p>
        </header>

        {error && (
          <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-4 text-sm">
            {error}
          </div>
        )}

        {isNotebookWeb && !webScope ? (
          <p role="status">{t('nimi.webConnect')}</p>
        ) : (
          <div className="grid gap-4">
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
              <div className="space-y-1">
                <h2 className="font-medium">{t('nimi.research')}</h2>
                <p className="text-sm text-muted-foreground">text.generate</p>
              </div>
              <div className="flex items-center gap-2">
                <nimi-model-pill slot-id="main" />
                <Button variant="outline" size="sm" onClick={() => openSlot('main')}>
                  {t('navigation.settings')}
                </Button>
              </div>
            </section>

            <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
              <div className="space-y-1">
                <h2 className="font-medium">{t('nimi.embedding')}</h2>
                <p className="text-sm text-muted-foreground">text.embed</p>
              </div>
              <div className="flex items-center gap-2">
                <nimi-model-pill slot-id="embed" />
                <Button variant="outline" size="sm" onClick={() => openSlot('embed')}>
                  {t('navigation.settings')}
                </Button>
              </div>
            </section>

            <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
              <div className="space-y-1">
                <h2 className="font-medium">{t('nimi.transcription')}</h2>
                <p className="text-sm text-muted-foreground">audio.transcribe</p>
              </div>
              <div className="flex items-center gap-2">
                <nimi-model-pill slot-id="transcribe" />
                <Button variant="outline" size="sm" onClick={() => openSlot('transcribe')}>
                  {t('navigation.settings')}
                </Button>
              </div>
            </section>

            <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
              <div className="space-y-1">
                <h2 className="font-medium">{t('nimi.narration')}</h2>
                <p className="text-sm text-muted-foreground">audio.synthesize</p>
              </div>
              <div className="flex items-center gap-2">
                <nimi-model-pill slot-id="speech" />
                <Button variant="outline" size="sm" onClick={() => openSlot('speech')}>
                  {t('navigation.settings')}
                </Button>
              </div>
            </section>
          </div>
        )}
      </div>
    </AppShell>
  )
}
