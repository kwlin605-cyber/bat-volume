import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type { ProcessingSettings } from '../domain/processing-settings'
import type { MaterialProfile } from '../domain/material-profile'
import type { StockPosition, WholeStockPreview } from '../domain/machined-stock'

export const PreviewStockContext = createContext<{
  wood: MaterialProfile | null
  width: number
  processing: ProcessingSettings
  position: StockPosition
  loadFile: (id: string) => Promise<File | null>
} | null>(null)

export function useWholeStockPreview(entryId: string | undefined, enabled: boolean) {
  const context = useContext(PreviewStockContext)
  const wood = context?.wood, width = context?.width, position = context?.position, loadFile = context?.loadFile
  const processing = context?.processing
  const request = useMemo(() => entryId && wood && width !== undefined && position && processing && loadFile
    ? { entryId, wood, width, position, processing, loadFile } : null, [entryId, wood, width, position, processing, loadFile])
  const [loaded, setLoaded] = useState<{ request: typeof request; stock: WholeStockPreview | null } | null>(null)
  useEffect(() => {
    if (!enabled || !request || loaded?.request === request) return
    let live = true
    let worker: Worker | undefined
    const finish = (stock: WholeStockPreview | null) => {
      if (live) setLoaded({ request, stock })
      worker?.terminate()
    }
    void request.loadFile(request.entryId).then(file => {
      if (!live) return
      if (!file) { finish(null); return }
      worker = new Worker(new URL('../workers/weighing.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = event => finish(event.data)
      worker.onerror = () => finish(null)
      worker.postMessage({ file, wood: request.wood, width: request.width, position: request.position, processing: request.processing, preview: true })
    }).catch(() => finish(null))
    return () => { live = false; worker?.terminate() }
  }, [enabled, request, loaded])
  return { stock: enabled && loaded?.request === request ? loaded.stock : null,
    missingWood: enabled && !wood, unavailable: enabled && !!request && loaded?.request === request && !loaded.stock }
}
