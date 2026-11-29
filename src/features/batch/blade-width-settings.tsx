import { useRef, useState } from 'react'
import { Button } from '../../components/ui/button'
import { parseBladeWidth } from '../../domain/blade-width'
import { text } from '../../i18n/zh-TW'
import { NumberField } from './material-number-field'

import { defaultPosition, type StockPosition } from '../../domain/weighing'

export function BladeWidthSettings({ width, onApply, position = defaultPosition, onPosition, onSaved }: {
  width: number; onApply: (width: number) => boolean | void; position?: StockPosition; onPosition?: (value: StockPosition) => boolean | void; onSaved?: () => void
}) {
  const [fixture, setFixture] = useState(String(position.fixtureY))
  const [reference, setReference] = useState(position.reference)
  const [draft, setDraft] = useState(String(width))
  const [error, setError] = useState('')
  const details = useRef<HTMLDetailsElement>(null)
  const summary = useRef<HTMLElement>(null)
  function close() {
    if (details.current) details.current.open = false
    summary.current?.focus()
  }
  return <details className="material-optional wood-blade" ref={details} onToggle={event => {
    if (event.currentTarget.open) { setDraft(String(width)); setFixture(String(position.fixtureY)); setReference(position.reference); setError('') }
  }}>
    <summary ref={summary}>{text.sharedBladeWidth} · {width} {text.millimetreUnit}</summary>
    <form onSubmit={event => {
      event.preventDefault()
      const value = parseBladeWidth(draft)
      if (value === null) { setError(text.invalidBladeWidth); return }
      if (!fixture.trim() || !Number.isFinite(Number(fixture))) { setError(text.invalidFixture); return }
      const bladeSaved = value === width || onApply(value) !== false
      const positionSaved = onPosition?.({ fixtureY: Number(fixture), reference }) !== false
      if (!bladeSaved || !positionSaved) { setError(text.storageUnavailable); return }
      onSaved?.()
      close()
    }}>
      <NumberField label={text.bladeWidth} unit={text.millimetreUnit} value={draft} change={value => { setDraft(value); setError('') }} />
      {onPosition && <>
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
