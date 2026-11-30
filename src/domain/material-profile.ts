import { positiveFinite, validWeightError, type MaterialSettings } from './weight'
import { initialMaterialSettings } from '../config/weight'

export interface MaterialProfile {
  id: string
  name: string
  diameterCm: number
  lengthCm: number
  wholeAllowanceMm?: number
  trimmedAllowanceMm?: number
  insetPercent?: number
  weightErrorPercent: number
  referenceDensity: number | null
}
export interface MaterialLibrary {
  profiles: MaterialProfile[]
  selectedId: string | null
}

export function cylinderVolumeCm3(diameterCm: number, lengthCm: number): number | null {
  if (!positiveFinite(diameterCm) || !positiveFinite(lengthCm)) return null
  const volume = Math.PI * (diameterCm / 2) ** 2 * lengthCm
  return positiveFinite(volume) ? volume : null
}

export function validMaterialProfile(profile: MaterialProfile): boolean {
  return typeof profile?.id === 'string' && !!profile.id && typeof profile.name === 'string' && !!profile.name.trim()
    && cylinderVolumeCm3(profile.diameterCm, profile.lengthCm) !== null
    && [profile.wholeAllowanceMm, profile.trimmedAllowanceMm].every(n => n === undefined || (Number.isFinite(n) && n >= 0))
    && (profile.insetPercent === undefined || (Number.isFinite(profile.insetPercent) && profile.insetPercent >= 0 && profile.insetPercent <= 50))
    && validWeightError(profile.weightErrorPercent)
    && (profile.referenceDensity === null || positiveFinite(profile.referenceDensity))
}

export function materialForCalculation(profile: MaterialProfile | null, trialWeightG: number | null = null): MaterialSettings {
  if (!profile) return initialMaterialSettings
  return {
    diameterCm: profile.diameterCm, lengthCm: profile.lengthCm,
    insetPercent: profile.insetPercent ?? 3,
    volumeCm3: cylinderVolumeCm3(profile.diameterCm, profile.lengthCm),
    weightErrorPercent: profile.weightErrorPercent, referenceDensity: profile.referenceDensity, weightG: trialWeightG,
  }
}

export function selectAvailableProfile(profiles: MaterialProfile[], preferred: string | null): MaterialLibrary {
  return { profiles, selectedId: profiles.some(p => p.id === preferred) ? preferred : profiles[0]?.id ?? null }
}

export function saveProfile(library: MaterialLibrary, profile: MaterialProfile): MaterialLibrary {
  const exists = library.profiles.some(item => item.id === profile.id)
  const profiles = exists ? library.profiles.map(item => item.id === profile.id ? profile : item) : [...library.profiles, profile]
  return { profiles, selectedId: exists ? library.selectedId : profile.id }
}
