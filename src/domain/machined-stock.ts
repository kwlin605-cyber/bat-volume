import { defaultProcessing } from './processing-settings'
import { calibration, ruleParameters } from '../config/analysis'
import { parseAnc } from './anc/parser'
import { extractProfile } from './anc/profile'
import { detectCuts } from './cuts/registry'
import { clipProfile } from './geometry/volume'
import type { MaterialProfile } from './material-profile'
import type { Cuts, Profile } from './types'

export interface StockPosition { fixtureY: number; reference: 'left' | 'center' | 'right' }
export const defaultPosition: StockPosition = { fixtureY: 0, reference: 'center' }
export function validPosition(value: StockPosition): boolean {
  return !!value && Number.isFinite(value.fixtureY) && ['left', 'center', 'right'].includes(value.reference)
}

export function stockSetup(anc: string, wood: MaterialProfile, width: number, position: StockPosition) {
  const program = parseAnc(anc, true)
  if (!program.sweeps.length || !validPosition(position)) return null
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
  const surface = (allowance: number) => extractProfile(program, {
    ...calibration, radiusOffsetMm: calibration.radiusOffsetMm + allowance,
  }, width, stock)
  return { stock, range, surface }
}

export function stockCuts(profile: Profile, range: Cuts) {
  const points = clipProfile(profile.points, range)
  return detectCuts({ ...profile, points, range }, { calibration, parameters: ruleParameters }).decision
}

export interface WholeStockPreview {
  profile: Pick<Profile, 'points' | 'range'>
  radius: number
  cuts: Partial<Cuts>
  rightUncutFrom: number
}

export function wholeStockPreview(anc: string, wood: MaterialProfile, width: number, position: StockPosition, settings = defaultProcessing): WholeStockPreview | null {
  const setup = stockSetup(anc, wood, width, position)
  if (!setup) return null
  if (setup.range.low > setup.range.high) {
    const { low, high, radius } = setup.stock
    const profile = { range: { low, high }, points: [low, high].map(y => ({ y, radius, line: 0 })) }
    return { profile, radius, cuts: {}, rightUncutFrom: low }
  }
  if (setup.range.low === setup.range.high) return null
  const profile = setup.surface(settings.wholeAllowanceMm)
  const decision = stockCuts(profile, setup.range)
  // Follow the exact boundary out to the last transition back to the stock radius.
  // Air travel beyond the wood, including a sloped retract, adds no machined length.
  const lastCutIndex = profile.points.findLastIndex(point => point.radius < setup.stock.radius)
  const rightUncutFrom = lastCutIndex < 0 ? setup.stock.low
    : (profile.points[lastCutIndex + 1] ?? profile.points[lastCutIndex]).y
  return { profile, radius: setup.stock.radius, cuts: decision.status === 'detected' ? decision.cuts : decision.partial, rightUncutFrom }
}
