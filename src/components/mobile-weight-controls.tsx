import { useRef, useState, type ReactNode } from 'react'
import { ClipboardList } from 'lucide-react'
import { positiveFinite, type WeightRange } from '../domain/weight'
import { parseRequirement } from '../features/batch/weight-input'
import { SettingsDialog } from '../features/batch/settings-dialog'
import { UnitSelector } from '../features/batch/unit-selector'
import type { CalculationMode } from '../hooks/use-weighing-preferences'
import { text } from '../i18n/zh-TW'
import { Button } from './ui/button'

export function RecordDialogButton({ model, children }: { model: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return <>
    <Button type="button" variant="outline" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <ClipboardList size={16} aria-hidden="true" />{text.recordAction}
    </Button>
    {open && <SettingsDialog title={text.weighing + ' · ' + model} closeLabel={text.closeWeighing} onDismiss={() => setOpen(false)}>
      {children}
    </SettingsDialog>}
  </>
}

type Props = {
  mode: CalculationMode
  changeMode?: (mode: CalculationMode) => void
  trialOz: string
  changeTrial?: (value: string) => void
  hasWood: boolean
  openWood: () => void
  requirement: WeightRange | null
  changeRequirement?: (range: WeightRange | null) => void
}

export function MobileWeightControls({ mode, changeMode, trialOz, changeTrial, hasWood, openWood, requirement, changeRequirement }: Props) {
  const [draft, setDraft] = useState<{ min: string; max: string; cup: string } | null>(null)
  const [error, setError] = useState('')
  const maxInput = useRef<HTMLInputElement>(null)
  const values = draft ?? {
    min: requirement ? String(requirement.min) : '',
    max: requirement ? String(requirement.max) : '',
    cup: String(requirement?.cupAllowanceG ?? 0),
  }
  function edit(field: keyof typeof values, value: string) {
    setDraft({ ...values, [field]: value })
    setError('')
  }
  function apply() {
    const parsed = parseRequirement(values.min, values.max || values.min, 'g', requirement, values.cup)
    if (parsed.error) {
      setError(parsed.error === 'cup' ? text.invalidCupAllowance : text.invalidPositiveNumber)
      return
    }
    changeRequirement?.(parsed.range)
    setDraft(null)
    setError('')
  }
  return <div className="mobile-weight-controls">
    <UnitSelector label={text.weightMode} modes={['target', 'stock'] as const} value={mode}
      modeLabel={value => value === 'target' ? text.specifyBatWeight : text.rawWeightMode}
      onChange={value => changeMode?.(value)} />
    {mode === 'target' ? <form onSubmit={event => { event.preventDefault(); apply() }}
      onKeyDown={event => {
        if (event.key === 'Escape') { setDraft(null); setError('') }
      }}>
      <div className="mobile-target-range">
        {(['min', 'max'] as const).map(field => <label key={field}>{field === 'min' ? text.minimumWeight : text.maximumWeight} ({text.weightUnit})
          <input ref={field === 'max' ? maxInput : undefined} type="number" step="any" inputMode="decimal"
            value={values[field]} onChange={e => edit(field, e.target.value)} onKeyDown={event => {
              if (field !== 'min' || event.key !== 'Enter') return
              event.preventDefault()
              if (!positiveFinite(Number(values.min))) { setError(text.invalidPositiveNumber); return }
              if (!values.max) edit('max', values.min)
              maxInput.current?.focus()
              maxInput.current?.select()
            }} />
        </label>)}
      </div>
      <details className="mobile-cup"><summary>{text.cupAllowance} · {values.cup || '0'}</summary>
        <input aria-label={text.cupAllowance} type="number" step="any" inputMode="decimal" value={values.cup} onChange={e => edit('cup', e.target.value)} />
      </details>
      {error && <p role="alert" className="weight-input-error">{error}</p>}
      {(draft || requirement) && <div className="material-actions">
        {draft && <Button type="submit">{text.applySettings}</Button>}
        {requirement && <Button type="button" variant="ghost" onClick={() => {
          changeRequirement?.(null); setDraft(null); setError('')
        }}>{text.clearSpecifiedWeight}</Button>}
      </div>}
    </form> : hasWood ? <label>{text.rawWeightMode} ({text.ounceUnit})
      <input type="number" step="any" inputMode="decimal" value={trialOz} onChange={e => changeTrial?.(e.target.value)} />
      {trialOz && !positiveFinite(Number(trialOz)) && <span role="alert" className="weight-input-error">{text.invalidPositiveNumber}</span>}
    </label> : <Button type="button" variant="outline" onClick={openWood}>{text.selectMaterialFirst}</Button>}
  </div>
}
