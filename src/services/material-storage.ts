import { materialStorage } from '../config/weight'
import { validMaterialProfile, type MaterialLibrary } from '../domain/material-profile'
import type { SettingsStorage } from './settings-storage'

const emptyLibrary = (): MaterialLibrary => ({ profiles: [], selectedId: null })

function validLibrary(library: MaterialLibrary): boolean {
  if (!library || !Array.isArray(library.profiles) || !library.profiles.every(validMaterialProfile)) return false
  const ids = new Set(library.profiles.map(profile => profile.id))
  return ids.size === library.profiles.length && (ids.size === 0 ? library.selectedId === null : (typeof library.selectedId === 'string' && ids.has(library.selectedId)))
}

export function readMaterialLibrary(storage: SettingsStorage) {
  try {
    const raw = storage.getItem(materialStorage.key)
    const saved = raw ? JSON.parse(raw) : null
    const library: MaterialLibrary = saved?.version === materialStorage.version && validLibrary(saved.library) ? saved.library : emptyLibrary()
    return { library, unavailable: false }
  } catch { return { library: emptyLibrary(), unavailable: true } }
}

export function saveMaterialLibrary(storage: SettingsStorage, library: MaterialLibrary) {
  if (!validLibrary(library)) return false
  try {
    const profiles = library.profiles.map(({ id, name, diameterCm, lengthCm, weightErrorPercent, referenceDensity, weightG, wholeAllowanceMm, trimmedAllowanceMm, insetPercent }) =>
      ({ id, name, diameterCm, lengthCm, weightErrorPercent, referenceDensity, weightG, wholeAllowanceMm, trimmedAllowanceMm, insetPercent }))
    storage.setItem(materialStorage.key, JSON.stringify({ version: materialStorage.version, library: { profiles, selectedId: library.selectedId } }))
    return true
  } catch { return false }
}
