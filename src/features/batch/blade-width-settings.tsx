import { useRef, useState } from 'react'
import { Button } from '../../components/ui/button'
import { parseBladeWidth } from '../../domain/blade-width'
import { text } from '../../i18n/zh-TW'
import { NumberField } from './material-number-field'

import { defaultProcessing, validProcessing, type ProcessingSettings } from '../../domain/processing-settings'
import { defaultPosition, type StockPosition } from '../../domain/weighing'

export function BladeWidthSettings({ width, onApply, position = defaultPosition, onPosition, processing = defaultProcessing, showTrimmed = true, onSaved }: {
  width: number; onApply: (width: number) => boolean | void; position?: StockPosition; processing?: ProcessingSettings; showTrimmed?: boolean; onPosition?: (value: StockPosition, processing: ProcessingSettings) => boolean | void; onSaved?: () => void
}) {
  const [fixture, setFixture] = useState(String(position.fixtureY))
  const [reference, setReference] = useState(position.reference)
  const [whole, setWhole] = useState(String(processing.wholeAllowanceMm))
  const [trimmed, setTrimmed] = useState(String(processing.trimmedAllowanceMm))
  const [inset, setInset] = useState(String(processing.insetPercent))
  const [draft, setDraft] = useState(String(width))
  const [error, setError] = useState('')
  const details = useRef<HTMLDetailsElement>(null)
  const summary = useRef<HTMLElement>(null)
  function close() {
    if (details.current) details.current.open = false
    summary.current?.focus()
  }
  function beginEditing() {
    if (!details.current?.open) {
      setWhole(String(processing.wholeAllowanceMm))
      setTrimmed(String(processing.trimmedAllowanceMm))
      setInset(String(processing.insetPercent))
      setDraft(String(width))
      setFixture(String(position.fixtureY))
      setReference(position.reference)
      setError('')
    }
  }
  return <details className="material-optional wood-blade" ref={details}>
    <summary ref={summary} onClick={beginEditing}>{text.processingSettings} · {width} {text.millimetreUnit}</summary>
    <form onSubmit={event => {
      event.preventDefault()
      const value = parseBladeWidth(draft)
      if (value === null) { setError(text.invalidBladeWidth); return }
      if (!fixture.trim() || !Number.isFinite(Number(fixture))) { setError(text.invalidFixture); return }
      const next = { wholeAllowanceMm: Number(whole), trimmedAllowanceMm: Number(trimmed), insetPercent: Number(inset) }
      if ([whole, trimmed, inset].some(input => !input.trim()) || !validProcessing(next)) {
        setError(text.invalidAllowances)
        return
      }
      const bladeSaved = value === width || onApply(value) !== false
      const positionSaved = onPosition?.({ fixtureY: Number(fixture), reference }, next) !== false
      if (!bladeSaved || !positionSaved) { setError(text.storageUnavailable); return }
      onSaved?.()
      close()
    }}>
      <NumberField label={text.bladeWidth} unit={text.millimetreUnit} value={draft} change={value => { setDraft(value); setError('') }} />
      {onPosition && <>
        <NumberField label={text.wholeAllowance} unit={text.millimetreUnit} value={whole} change={setWhole} />
        {showTrimmed && <NumberField label={text.trimmedAllowance} unit={text.millimetreUnit} value={trimmed} change={setTrimmed} />}
        <NumberField label={text.selectionInset} unit={text.percentUnit} value={inset} change={setInset} />
        <NumberField signed label={text.fixtureY} unit={text.millimetreUnit} value={fixture} change={setFixture} />
        <label className="material-field">{text.bladeReference}<select value={reference} onChange={e => setReference(e.target.value as StockPosition['reference'])}>
          <option value="center">{text.bladeCenter}</option><option value="left">{text.bladeLeft}</option><option value="right">{text.bladeRight}</option>
        </select></label>
      </>}
      {error && <p role="alert" className="weight-input-error">{error}</p>}
      <div className="material-actions"><Button type="button" variant="outline" onClick={close}>{text.cancel}</Button>
        <Button type="submit">{text.applySettings}</Button></div>
    </form>
  </details>
}
