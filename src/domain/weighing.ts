import { calibration, ruleParameters } from '../config/analysis'
import { parseAnc } from './anc/parser'
import { extractProfile } from './anc/profile'
import { detectCuts } from './cuts/registry'
import { clipProfile, integrateVolumeMm3 } from './geometry/volume'
import type { MaterialProfile } from './material-profile'
import { positiveFinite } from './weight'

export type Stage = 'whole' | 'trimmed'
export type StageVolumes = Record<Stage, number | null>
export interface StockPosition { fixtureY: number; reference: 'left' | 'center' | 'right' }
export const defaultPosition: StockPosition = { fixtureY: 0, reference: 'center' }
export function validPosition(value: StockPosition): boolean {
  return !!value && Number.isFinite(value.fixtureY) && ['left', 'center', 'right'].includes(value.reference)
}

export function weighingVolumes(anc: string, wood: MaterialProfile, width: number, position: StockPosition): StageVolumes {
  const volumes: StageVolumes = { whole: null, trimmed: null }
  const program = parseAnc(anc, true)
  if (!program.sweeps.length || !validPosition(position)) return volumes
  const half = width / 2
  const offset = { left: half, center: 0, right: -half }[position.reference]
  // Work in the programmed Y frame. Translating the stock gives the same relative tool travel.
  const low = position.fixtureY - offset
  const stock = { low, high: low + wood.lengthCm * 10, radius: wood.diameterCm * 5 }
  const sweep = { low: Infinity, high: -Infinity }
  for (const pass of program.sweeps) for (const point of pass.points) {
    sweep.low = Math.min(sweep.low, point.y - half)
    sweep.high = Math.max(sweep.high, point.y + half)
  }
  const range = { low: Math.max(stock.low, sweep.low), high: Math.min(stock.high, sweep.high) }
  if (range.low >= range.high) return volumes
  const surface = (allowance: number) => extractProfile(program, {
    ...calibration, radiusOffsetMm: calibration.radiusOffsetMm + allowance,
  }, width, stock)
  const whole = surface(wood.wholeAllowanceMm ?? 0)
  volumes.whole = integrateVolumeMm3(whole.points) / 1000
  const trimmed = wood.trimmedAllowanceMm === wood.wholeAllowanceMm ? whole : surface(wood.trimmedAllowanceMm ?? 0)
  const points = clipProfile(trimmed.points, range)
  const { decision } = detectCuts({ ...trimmed, points, range }, { calibration, parameters: ruleParameters })
  if (decision.status === 'detected') volumes.trimmed = integrateVolumeMm3(clipProfile(points, decision.cuts)) / 1000
  return volumes
}

export interface WeighingRow { raw: string; processed: string; stage: Stage }
export function emptyRows(): WeighingRow[] {
  return Array.from({ length: 4 }, () => ({ raw: '', processed: '', stage: 'whole' }))
}
export interface Measurement { rawG: number; processedG: number; stage: Stage; volumeCm3: number }
export function prepareMeasurements(rows: WeighingRow[], volumes: StageVolumes) {
  const measurements: Measurement[] = []
  for (const row of rows) {
    if ((row.raw && !positiveFinite(Number(row.raw))) || (row.processed && !positiveFinite(Number(row.processed)))) {
      return { error: 'invalidPositiveNumber' } as const
    }
    if (!row.raw || !row.processed) continue
    const volumeCm3 = volumes[row.stage]
    if (!positiveFinite(volumeCm3)) return { error: 'noStageVolume' } as const
    measurements.push({ rawG: Number(row.raw), processedG: Number(row.processed), stage: row.stage, volumeCm3 })
  }
  return measurements.length ? { measurements } as const : { error: 'pairRequired' } as const
}
