import { clipProfile, integrateVolumeMm3 } from './geometry/volume'
import type { MaterialProfile } from './material-profile'
import { positiveFinite } from './weight'
import { stockSetup, stockCuts, type StockPosition } from './machined-stock'
export { defaultPosition, validPosition, type StockPosition } from './machined-stock'

export type Stage = 'whole' | 'trimmed'
export type StageVolumes = Record<Stage, number | null>
export function weighingVolumes(anc: string, wood: MaterialProfile, width: number, position: StockPosition): StageVolumes {
  const volumes: StageVolumes = { whole: null, trimmed: null }
  const setup = stockSetup(anc, wood, width, position)
  if (!setup || setup.range.low >= setup.range.high) return volumes
  const { surface, range } = setup
  const whole = surface(wood.wholeAllowanceMm ?? 0)
  volumes.whole = integrateVolumeMm3(whole.points) / 1000
  const trimmed = wood.trimmedAllowanceMm === wood.wholeAllowanceMm ? whole : surface(wood.trimmedAllowanceMm ?? 0)
  const decision = stockCuts(trimmed, range)
  if (decision.status === 'detected') volumes.trimmed = integrateVolumeMm3(clipProfile(trimmed.points, decision.cuts)) / 1000
  return volumes
}

export const stages = ['whole', 'trimmed'] as const
export interface WeighingRow { raw: string; whole: string; trimmed: string }
export function emptyRows(): WeighingRow[] {
  return Array.from({ length: 4 }, () => ({ raw: '', whole: '', trimmed: '' }))
}
export interface StageMeasurement { weightG: number; volumeCm3: number }
export interface Measurement { rawG: number; whole: StageMeasurement | null; trimmed: StageMeasurement | null }
export interface WoodDimensions { materialId: string; diameterCm: number; lengthCm: number }

export function prepareMeasurements(rows: WeighingRow[], volumes: StageVolumes) {
  const measurements: Measurement[] = []
  for (const row of rows) {
    if ([row.raw, row.whole, row.trimmed].some(v => v && !positiveFinite(Number(v)))) {
      return { error: 'invalidPositiveNumber' } as const
    }
    if (!row.raw || (!row.whole && !row.trimmed)) continue
    const item: Measurement = { rawG: Number(row.raw), whole: null, trimmed: null }
    for (const stage of stages) {
      if (!row[stage]) continue
      const volumeCm3 = volumes[stage]
      if (!positiveFinite(volumeCm3)) return { error: 'noStageVolume' } as const
      item[stage] = { weightG: Number(row[stage]), volumeCm3 }
    }
    measurements.push(item)
  }
  return measurements.length ? { measurements } as const : { error: 'pairRequired' } as const
}
