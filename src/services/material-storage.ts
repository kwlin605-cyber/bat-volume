import { validCloudWoods, type MaterialState } from '../domain/material-sync'
import { materialStorage, publicMaterialKey } from '../config/weight'
import { validMaterialProfile, type MaterialLibrary } from '../domain/material-profile'
import type { SettingsStorage } from './settings-storage'

const emptyLibrary = (): MaterialLibrary => ({ profiles: [], selectedId: null })

function validLibrary(library: MaterialLibrary): boolean {
  if (!library || !Array.isArray(library.profiles) || !library.profiles.every(validMaterialProfile)) return false
  const ids = new Set(library.profiles.map(profile => profile.id))
  return ids.size === library.profiles.length && (ids.size === 0 ? library.selectedId === null : (typeof library.selectedId === 'string' && ids.has(library.selectedId)))
}

// Project older device records onto the current settings before using or syncing them.
function settingsOnly({ id, name, diameterCm, lengthCm, weightErrorPercent, referenceDensity, wholeAllowanceMm, trimmedAllowanceMm, insetPercent }: MaterialLibrary['profiles'][number]) {
  return { id, name, diameterCm, lengthCm, weightErrorPercent, referenceDensity, wholeAllowanceMm, trimmedAllowanceMm, insetPercent }
}
export function readMaterialState(storage: SettingsStorage) {
  const empty: MaterialState = { ...emptyLibrary(), bases: {} }
  try {
    const raw = storage.getItem(materialStorage.key)
    const saved = raw ? JSON.parse(raw) : null
    if (saved?.version !== materialStorage.version || !validLibrary(saved.library)) {
      return { state: empty, ownerDevice: false, unavailable: false }
    }
    const state: MaterialState = { ...saved.library, profiles: saved.library.profiles.map(settingsOnly), bases: {} }
    for (const profile of state.profiles) {
      const base = saved.bases?.[profile.id]
      if (base === null) state.bases[profile.id] = null
      else if (validCloudWoods([base])) state.bases[profile.id] = { version: base.version, profile: settingsOnly(base.profile) }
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
    const profiles = library.profiles.map(settingsOnly)
    const snapshots = bases && Object.fromEntries(Object.entries(bases).map(([id, base]) =>
      [id, base && { version: base.version, profile: settingsOnly(base.profile) }]))
    storage.setItem(materialStorage.key, JSON.stringify({ version: materialStorage.version, ...(snapshots ? { bases: snapshots, ownerDevice } : {}), library: { profiles, selectedId: library.selectedId } }))
    return true
  } catch { return false }
}

export function readPublicLibrary(storage: SettingsStorage): MaterialLibrary {
  const raw = storage.getItem(publicMaterialKey)
  const library = raw && JSON.parse(raw)
  return validLibrary(library) ? library : emptyLibrary()
}
