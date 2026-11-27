import type { MaterialSettings } from '../domain/weight'

export const initialMaterialSettings: MaterialSettings = { referenceDensity: null, volumeCm3: null, weightG: null, weightErrorPercent: 0 }
export const materialStorage = { key: 'bat-volume.material', version: 4 } as const
