import { useEffect, useMemo, useState } from 'react'
import type { MaterialProfile } from '../domain/material-profile'
import type { ProcessingSettings } from '../domain/processing-settings'
import type { StageVolumes, StockPosition } from '../domain/weighing'

export function useStageVolumes(entryId: string | undefined, wood: MaterialProfile | null, width: number,
  position: StockPosition, processing: ProcessingSettings, loadFile: (id: string) => Promise<File | null>) {
  const request = useMemo(() => entryId && wood ? { entryId, wood, width, position, processing } : null,
    [entryId, wood, width, position, processing])
  const [loaded, setLoaded] = useState<{ request: typeof request; volumes: StageVolumes } | null>(null)
  useEffect(() => {
    if (!request) return
    let live = true
    let worker: Worker | undefined
    const finish = (volumes: StageVolumes = { whole: null, trimmed: null }) => {
      if (live) setLoaded({ request, volumes })
      worker?.terminate()
    }
    void loadFile(request.entryId).then(file => {
      if (!live) return
      if (!file) { finish(); return }
      worker = new Worker(new URL('../workers/weighing.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = event => finish(event.data)
      worker.onerror = () => finish()
      worker.postMessage({ ...request, file })
    }).catch(() => finish())
    return () => { live = false; worker?.terminate() }
  }, [request, loadFile])
  return loaded && loaded.request === request ? loaded.volumes : null
}
