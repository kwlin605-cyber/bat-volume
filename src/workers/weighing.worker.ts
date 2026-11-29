import { weighingVolumes, type StageVolumes, type StockPosition } from '../domain/weighing'
import type { MaterialProfile } from '../domain/material-profile'

export interface WeighingRequest { file: File; wood: MaterialProfile; width: number; position: StockPosition }
self.onmessage = async ({ data }: MessageEvent<WeighingRequest>) => {
  let result: StageVolumes = { whole: null, trimmed: null }
  try { result = weighingVolumes(await data.file.text(), data.wood, data.width, data.position) }
  catch { /* Unusable geometry remains unknown for both stages. */ }
  self.postMessage(result)
}
