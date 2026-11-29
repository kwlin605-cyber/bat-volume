import { validCloudWoods, type MaterialState } from '../domain/material-sync'
import { materialStorage } from '../config/weight'
import { validMaterialProfile, type MaterialLibrary } from '../domain/material-profile'
import type { SettingsStorage } from './settings-storage'

const emptyLibrary = (): MaterialLibrary => ({ profiles: [], selectedId: null })

function validLibrary(library: MaterialLibrary): boolean {
  if (!library || !Array.isArray(library.profiles) || !library.profiles.every(validMaterialProfile)) return false
  const ids = new Set(library.profiles.map(profile => profile.id))
  return ids.size === library.profiles.length && (ids.size === 0 ? library.selectedId === null : (typeof library.selectedId === 'string' && ids.has(library.selectedId)))
}

export function readMaterialState(storage: SettingsStorage) {
  const empty: MaterialState = { ...emptyLibrary(), bases: {} }
  try {
    const raw = storage.getItem(materialStorage.key)
    const saved = raw ? JSON.parse(raw) : null
    if (saved?.version !== materialStorage.version || !validLibrary(saved.library)) {
      return { state: empty, ownerDevice: false, unavailable: false }
    }
    const state: MaterialState = { ...saved.library, bases: {} }
    for (const profile of state.profiles) {
      const base = saved.bases?.[profile.id]
      if (base === null || validCloudWoods([base])) state.bases[profile.id] = base
    }
    return { state, ownerDevice: saved.ownerDevice === true, unavailable: false }
  } catch { return { state: empty, ownerDevice: false, unavailable: true } }
}

export function readMaterialLibrary(storage: SettingsStorage) {
  const { state: { profiles, selectedId }, unavailable } = readMaterialState(storage)
  return { library: { profiles, selectedId }, unavailable }
}

export function saveMaterialLibrary(storage: SettingsStorage, library: MaterialLibrary, bases?: MaterialState['bases'], ownerDevice = false) {
  if (!validLibrary(library)) return false
  try {
    const profiles = library.profiles.map(({ id, name, diameterCm, lengthCm, weightErrorPercent, referenceDensity, weightG, wholeAllowanceMm, trimmedAllowanceMm, insetPercent }) =>
      ({ id, name, diameterCm, lengthCm, weightErrorPercent, referenceDensity, weightG, wholeAllowanceMm, trimmedAllowanceMm, insetPercent }))
    storage.setItem(materialStorage.key, JSON.stringify({ version: materialStorage.version, ...(bases ? { bases, ownerDevice } : {}), library: { profiles, selectedId: library.selectedId } }))
    return true
  } catch { return false }
}
