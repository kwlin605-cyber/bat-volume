export interface ProcessingSettings {
  wholeAllowanceMm: number
  trimmedAllowanceMm: number
  insetPercent: number
}

export const defaultProcessing: ProcessingSettings = {
  wholeAllowanceMm: 0, trimmedAllowanceMm: 0, insetPercent: 3,
}

export function validProcessing(value: ProcessingSettings): boolean {
  return !!value && [value.wholeAllowanceMm, value.trimmedAllowanceMm, value.insetPercent]
    .every(n => Number.isFinite(n) && n >= 0) && value.insetPercent <= 50
}
