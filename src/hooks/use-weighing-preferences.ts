import { useState } from 'react'
import { defaultPosition, validPosition, type StockPosition } from '../domain/weighing'

export type CalculationMode = 'target' | 'stock'
interface Preferences { mode: CalculationMode; position: StockPosition }
const key = 'bat-volume.weighing-preferences'
const defaults: Preferences = { mode: 'target', position: defaultPosition }
export function useWeighingPreferences() {
  const [state, setState] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(key) ?? 'null') as Preferences | null
      const value: Preferences = {
        mode: stored?.mode === 'stock' ? 'stock' : 'target',
        position: stored && validPosition(stored.position) ? stored.position : defaults.position,
      }
      return { value, unavailable: false }
    } catch { return { value: defaults, unavailable: true } }
  })
  function change(patch: Partial<Preferences>) {
    const value = { ...state.value, ...patch }
    try { localStorage.setItem(key, JSON.stringify(value)); setState({ value, unavailable: false }); return true }
    catch { setState({ value, unavailable: true }); return false }
  }
  return { ...state, change }
}
