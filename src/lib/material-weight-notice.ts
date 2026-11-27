import type { MaterialWeight } from '../domain/weight'
import { text } from '../i18n/zh-TW'

export function materialWeightNotice(weight: MaterialWeight | null, hasTarget: boolean) {
  if (weight?.kind !== 'unavailable') return undefined
  switch (weight.reason) {
    case 'missingMaterialVolume': return hasTarget ? text.noMaterialForTarget : undefined
    case 'materialTooSmall':
    case 'materialTooShort':
    case 'materialTooThin':
    case 'materialTooShortAndThin': return text[weight.reason]
    default: return undefined
  }
}
