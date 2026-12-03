import type { ProcessingSettings } from '../domain/processing-settings'
import { weighingVolumes, type StageVolumes, type StockPosition } from '../domain/weighing'
import type { MaterialProfile } from '../domain/material-profile'
import { wholeStockPreview, type WholeStockPreview } from '../domain/machined-stock'

export interface WeighingRequest { preview?: boolean; file: File; wood: MaterialProfile; width: number; position: StockPosition; processing: ProcessingSettings }
self.onmessage = async ({ data }: MessageEvent<WeighingRequest>) => {
  let result: StageVolumes | WholeStockPreview | null = data.preview ? null : { whole: null, trimmed: null }
  try {
    const calculate = data.preview ? wholeStockPreview : weighingVolumes
    result = calculate(await data.file.text(), data.wood, data.width, data.position, data.processing)
  } catch { /* Failed geometry remains unavailable to the requesting view. */ }
  self.postMessage(result)
}
