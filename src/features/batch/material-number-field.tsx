import { text } from '../../i18n/zh-TW'

export function NumberField({ label, unit, value, change, optional = false }: {
  label: string; unit: string; value: string; change: (value: string) => void; optional?: boolean
}) {
  return <label className="material-field"><span>{label}</span><div>
    <input type="number" step="any" aria-label={label} placeholder={optional ? text.optionalField : undefined}
      value={value} onChange={event => change(event.target.value)} />
    <small>{unit}</small>
  </div></label>
}
