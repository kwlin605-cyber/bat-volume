import { useState } from 'react'
import { defaultPosition, validPosition, type StockPosition } from '../domain/weighing'

interface Preferences { mode: 'estimate' | 'record'; model: string; position: StockPosition }
const key = 'bat-volume.weighing-preferences'
const defaults: Preferences = { mode: 'estimate', model: '', position: defaultPosition }
export function useWeighingPreferences() {
  const [state, setState] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(key) ?? 'null') as Preferences | null
      const valid = stored && ['estimate', 'record'].includes(stored.mode) && typeof stored.model === 'string' && validPosition(stored.position)
      return { value: valid ? stored : defaults, unavailable: false }
    } catch { return { value: defaults, unavailable: true } }
  })
  function change(patch: Partial<Preferences>) {
    const value = { ...state.value, ...patch }
    try { localStorage.setItem(key, JSON.stringify(value)); setState({ value, unavailable: false }); return true }
    catch { setState({ value, unavailable: true }); return false }
  }
  return { ...state, change }
}
