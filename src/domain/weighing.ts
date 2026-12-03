import { clipProfile, integrateVolumeMm3 } from './geometry/volume'
import type { AnalysisResult } from './types'
import type { MaterialProfile } from './material-profile'
import { fromGrams, toGrams, type WeightUnit } from './weight-unit'
import { positiveFinite } from './weight'
import { defaultProcessing } from './processing-settings'
import { stockSetup, stockCuts, type StockPosition } from './machined-stock'
export { defaultPosition, validPosition, type StockPosition } from './machined-stock'

export type Stage = 'whole' | 'trimmed'
export type StageVolumes = Record<Stage, number | null>
export function supportsStageVolumes(result: AnalysisResult): boolean {
  return result.status === 'calculated' || Boolean(result.profile) || result.code === 'noProfile'
}

export function weighingVolumes(anc: string, wood: MaterialProfile, width: number, position: StockPosition, settings = defaultProcessing): StageVolumes {
  const volumes: StageVolumes = { whole: null, trimmed: null }
  const setup = stockSetup(anc, wood, width, position)
  if (!setup || setup.range.low >= setup.range.high) return volumes
  const { surface, range } = setup
  const whole = surface(settings.wholeAllowanceMm)
  volumes.whole = integrateVolumeMm3(whole.points) / 1000
  const trimmed = settings.trimmedAllowanceMm === settings.wholeAllowanceMm ? whole : surface(settings.trimmedAllowanceMm)
  const decision = stockCuts(trimmed, range)
  if (decision.status === 'detected') volumes.trimmed = integrateVolumeMm3(clipProfile(trimmed.points, decision.cuts)) / 1000
  return volumes
}

export const stages = ['whole', 'trimmed'] as const
// Drafts written before ounce entry have an untagged gram value.
export interface WeighingRow { raw: string; rawUnit?: WeightUnit; whole: string; trimmed: string }
export function rawInputOz(row: WeighingRow): string {
  if (!row.raw || row.rawUnit === 'oz') return row.raw
  return String(fromGrams(Number(row.raw), 'oz'))
}
export function emptyRows(): WeighingRow[] {
  return Array.from({ length: 4 }, () => ({ raw: '', rawUnit: 'oz', whole: '', trimmed: '' }))
}
export interface StageMeasurement { weightG: number; volumeCm3: number }
export interface Measurement { rawG: number; whole: StageMeasurement | null; trimmed: StageMeasurement | null }
export interface WoodDimensions { materialId: string; diameterCm: number; lengthCm: number }

export function prepareMeasurements(rows: WeighingRow[], volumes: StageVolumes, showTrimmed = true) {
  const measurements: Measurement[] = []
  let hiddenEntries = false
  for (const row of rows) {
    // Keep both stages of one stick together if its trimmed measurement is hidden.
    if (!showTrimmed && row.trimmed) { hiddenEntries = true; continue }
    if ([row.raw, row.whole, row.trimmed].some(v => v && !positiveFinite(Number(v)))) {
      return { error: 'invalidPositiveNumber' } as const
    }
    if (!row.raw || (!row.whole && !row.trimmed)) continue
    const rawG = toGrams(Number(row.raw), row.rawUnit ?? 'g')
    if (!positiveFinite(rawG)) return { error: 'invalidPositiveNumber' } as const
    const item: Measurement = { rawG, whole: null, trimmed: null }
    for (const stage of stages) {
      if (!row[stage]) continue
      const volumeCm3 = volumes[stage]
      if (!positiveFinite(volumeCm3)) return { error: 'noStageVolume' } as const
      item[stage] = { weightG: Number(row[stage]), volumeCm3 }
    }
    measurements.push(item)
  }
  if (measurements.length) return { measurements } as const
  return { error: hiddenEntries ? 'hiddenDraftRows' : 'pairRequired' } as const
}
