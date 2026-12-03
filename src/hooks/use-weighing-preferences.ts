import { useEffect, useState } from 'react'
import { defaultProcessing, validProcessing, type ProcessingSettings } from '../domain/processing-settings'
import { defaultPosition, validPosition, type StockPosition } from '../domain/weighing'

export type CalculationMode = 'target' | 'stock'
interface Preferences { mode: CalculationMode; position: StockPosition; processing: ProcessingSettings; showRecords: boolean; showTrimmed: boolean }
const key = 'bat-volume.weighing-preferences'
const defaults: Preferences = { mode: 'target', position: defaultPosition, processing: defaultProcessing, showRecords: false, showTrimmed: false }
function readPreferences() {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? 'null') as Preferences | null
    const value: Preferences = {
      processing: stored?.processing && validProcessing(stored.processing) ? stored.processing : defaults.processing,
      showRecords: stored?.showRecords === true,
      showTrimmed: stored?.showTrimmed === true,
      mode: stored?.mode === 'stock' ? 'stock' : 'target',
      position: stored && validPosition(stored.position) ? stored.position : defaults.position,
    }
    return { value, unavailable: false }
  } catch { return { value: defaults, unavailable: true } }
}

export function useWeighingPreferences() {
  const [state, setState] = useState(readPreferences)
  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key === key || event.key === null) setState(readPreferences())
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [])
  function change(patch: Partial<Preferences>) {
    const disk = readPreferences()
    const value = { ...(disk.unavailable || state.unavailable ? state.value : disk.value), ...patch }
    try { localStorage.setItem(key, JSON.stringify(value)); setState({ value, unavailable: false }); return true }
    catch { setState({ value, unavailable: true }); return false }
  }
  return { ...state, change }
}
