import { useRef, useState } from 'react'
import { Button } from '../../components/ui/button'
import { parseBladeWidth } from '../../domain/blade-width'
import { text } from '../../i18n/zh-TW'
import { NumberField } from './material-number-field'

export function BladeWidthSettings({ width, onApply }: { width: number; onApply: (width: number) => void }) {
  const [draft, setDraft] = useState(String(width))
  const [error, setError] = useState(false)
  const details = useRef<HTMLDetailsElement>(null)
  const summary = useRef<HTMLElement>(null)
  function close() {
    if (details.current) details.current.open = false
    summary.current?.focus()
  }
  return <details className="material-optional wood-blade" ref={details} onToggle={event => {
    if (event.currentTarget.open) { setDraft(String(width)); setError(false) }
  }}>
    <summary ref={summary}>{text.sharedBladeWidth} · {width} {text.millimetreUnit}</summary>
    <form onSubmit={event => {
      event.preventDefault()
      const value = parseBladeWidth(draft)
      if (value === null) { setError(true); return }
      if (value !== width) onApply(value)
      close()
    }}>
      <NumberField label={text.bladeWidth} unit={text.millimetreUnit} value={draft} change={value => { setDraft(value); setError(false) }} />
      {error && <p role="alert" className="weight-input-error">{text.invalidBladeWidth}</p>}
      <div className="material-actions"><Button type="button" variant="outline" onClick={close}>{text.cancel}</Button>
        <Button type="submit">{text.applySettings}</Button></div>
    </form>
  </details>
}
