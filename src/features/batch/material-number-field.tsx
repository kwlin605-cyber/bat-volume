import { finishRawWeight } from '../../lib/weight-display'
import { useId } from 'react'
import { text } from '../../i18n/zh-TW'

export function NumberField({ label, unit, value, change, optional = false, signed = false, finishOnEnter = false }: {
  label: string; unit: string; value: string; change: (value: string) => void; optional?: boolean; signed?: boolean; finishOnEnter?: boolean
}) {
  const unitId = useId()
  return <label className="material-field"><span>{label}</span><div>
    <input type="number" step="any" inputMode={signed ? 'text' : 'decimal'} aria-label={label} aria-describedby={unitId} placeholder={optional ? text.optionalField : undefined}
      enterKeyHint={finishOnEnter ? "done" : undefined} onKeyDown={finishOnEnter ? finishRawWeight : undefined}
      value={value} onChange={event => change(event.target.value)} />
    <small id={unitId}>{unit}</small>
  </div></label>
}
