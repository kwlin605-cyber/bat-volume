import { text } from '../i18n/zh-TW'
import { formatWeightInUnit, weightDisplay } from './weight-display'

export const formatVolume = (value: number) => new Intl.NumberFormat(text.locale, { maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(value)
export const formatCoordinate = (value: number) => new Intl.NumberFormat(text.locale, { maximumFractionDigits: 2 }).format(value)
export function formatCorrectionPercent(value: number): string {
  const rounded = Number(value.toFixed(2))
  // Keep the editable value inside the allowed range at the open lower limit.
  return String(rounded <= -100 ? value : rounded)
}
export const formatDimension = (value: number) => new Intl.NumberFormat(text.locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(value)
export const formatWeight = (value: number) => formatWeightInUnit(value, 'g')
export const formatWeightRange = (min: number, max: number) => weightDisplay(min, max, 'g').display
