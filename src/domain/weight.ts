export interface MaterialSettings { insetPercent?: number; diameterCm?: number; lengthCm?: number; referenceDensity: number | null; volumeCm3: number | null; weightG: number | null; weightErrorPercent: number | null }
export interface WeightRange { min: number; max: number; cupAllowanceG?: number }
export type MaterialWeight =
  | { kind: 'reference'; weightG: number }
  | { kind: 'recommended'; range: WeightRange }
  | { kind: 'unavailable'; reason: 'missingMaterialVolume' | 'missingBatVolume' | MaterialFitIssue | 'invalidWeight' }

export const positiveFinite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0
export const validWeightError = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > -100
export const validWeightRange = (value: WeightRange) => positiveFinite(value.min) && positiveFinite(value.max) && value.max >= value.min && (value.cupAllowanceG === undefined || (Number.isFinite(value.cupAllowanceG) && value.cupAllowanceG >= 0))
export function weightCorrectionFactor(error: number | null): number | null {
  return error === null ? 1 : validWeightError(error) ? 1 + error / 100 : null
}
export function materialDensity(material: MaterialSettings) {
  const density = positiveFinite(material.volumeCm3) && positiveFinite(material.weightG)
    ? material.weightG / material.volumeCm3 : material.referenceDensity
  return positiveFinite(density) ? density : null
}
export function estimateBatWeight(material: MaterialSettings, batVolumeCm3: number | null): number | null {
  if (!positiveFinite(batVolumeCm3)) return null
  const density = materialDensity(material), factor = weightCorrectionFactor(material.weightErrorPercent)
  if (density === null || factor === null) return null
  const weightG = batVolumeCm3 * density * factor
  return positiveFinite(weightG) ? weightG : null
}
export type BatSize = { lengthMm: number; maximumDiameterMm: number }
export type MaterialFitIssue = 'materialTooShort' | 'materialTooThin' | 'materialTooShortAndThin' | 'materialTooSmall'

export function materialFitIssue(material: MaterialSettings, volumeCm3: number | null, size?: BatSize): MaterialFitIssue | null {
  const short = size && material.lengthCm !== undefined && size.lengthMm > material.lengthCm * 10
  const thin = size && material.diameterCm !== undefined && size.maximumDiameterMm > material.diameterCm * 10
  if (short && thin) return 'materialTooShortAndThin'
  if (short) return 'materialTooShort'
  if (thin) return 'materialTooThin'
  return positiveFinite(volumeCm3) && positiveFinite(material.volumeCm3) && material.volumeCm3 < volumeCm3 ? 'materialTooSmall' : null
}

export function measuredCorrection(material: MaterialSettings, volumeCm3: number, size: BatSize, rawG: number, finishedG: number): number | null {
  if (!positiveFinite(rawG) || !positiveFinite(finishedG) || !positiveFinite(material.volumeCm3) || materialFitIssue(material, volumeCm3, size)) return null
  const baseline = estimateBatWeight({ ...material, weightG: rawG, weightErrorPercent: 0 }, volumeCm3)
  if (baseline === null) return null
  const percent = 100 * (finishedG / baseline - 1)
  return validWeightError(percent) ? percent : null
}

export function calculateMaterialWeight(material: MaterialSettings, batVolumeCm3: number | null, required: WeightRange | null, size?: BatSize): MaterialWeight {
  if (!positiveFinite(material.volumeCm3)) return { kind: 'unavailable', reason: 'missingMaterialVolume' }
  const issue = materialFitIssue(material, batVolumeCm3, size)
  if (issue) return { kind: 'unavailable', reason: issue }
  if (!required) {
    const density = materialDensity(material)
    const weightG = positiveFinite(material.weightG) ? material.weightG : density === null ? null : material.volumeCm3 * density
    return positiveFinite(weightG) ? { kind: 'reference', weightG } : { kind: 'unavailable', reason: 'invalidWeight' }
  }
  if (!validWeightRange(required)) return { kind: 'unavailable', reason: 'invalidWeight' }
  if (!positiveFinite(batVolumeCm3)) return { kind: 'unavailable', reason: 'missingBatVolume' }
  const factor = weightCorrectionFactor(material.weightErrorPercent)
  if (factor === null) return { kind: 'unavailable', reason: 'invalidWeight' }
  // The measured error changes the raw weight needed to meet an unchanged target.
  const ratio = (material.volumeCm3 / batVolumeCm3) / factor
  const low = required.min * ratio
  const high = (required.max + (required.cupAllowanceG ?? 0)) * ratio
  const inset = (high - low) * ((material.insetPercent ?? 0) / 100)
  const range = { min: low + inset, max: high - inset }
  return validWeightRange(range) ? { kind: 'recommended', range } : { kind: 'unavailable', reason: 'invalidWeight' }
}
