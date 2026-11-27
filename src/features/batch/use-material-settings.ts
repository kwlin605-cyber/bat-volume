import { useMemo, useState } from 'react'
import { materialForCalculation, saveProfile, type MaterialLibrary, type MaterialProfile } from '../../domain/material-profile'
import { readMaterialLibrary, saveMaterialLibrary } from '../../services/material-storage'

export function useMaterialSettings() {
  const [state, setState] = useState(() => {
    try { return readMaterialLibrary(window.localStorage) }
    catch { return { library: { profiles: [], selectedId: null } as MaterialLibrary, unavailable: true } }
  })
  const { library } = state
  const selected = library.profiles.find(profile => profile.id === library.selectedId) ?? null
  const material = useMemo(() => materialForCalculation(selected), [selected])
  function persist(next: MaterialLibrary) {
    let saved = false
    try { saved = saveMaterialLibrary(window.localStorage, next) } catch { /* Access to localStorage can itself be denied. */ }
    setState({ library: next, unavailable: !saved })
  }
  function selectProfile(id: string) {
    if (library.profiles.some(profile => profile.id === id)) persist({ ...library, selectedId: id })
  }
  function applyProfile(profile: MaterialProfile) { persist(saveProfile(library, profile)) }
  return { material, selected, profiles: library.profiles, selectProfile, applyProfile, storageUnavailable: state.unavailable }
}
