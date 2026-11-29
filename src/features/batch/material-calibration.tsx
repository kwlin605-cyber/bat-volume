import { Button } from '../../components/ui/button'
import { useRef, useState } from 'react'
import { text } from '../../i18n/zh-TW'
import { measuredCorrection, materialFitIssue, positiveFinite, type BatSize } from '../../domain/weight'
import { materialForCalculation, type MaterialProfile } from '../../domain/material-profile'
import { formatCorrectionPercent } from '../../lib/format'
import { NumberField } from './material-number-field'

interface Props {
  profile: MaterialProfile
  volumeCm3: number
  dimensions: BatSize
  onApply: (profile: MaterialProfile) => void
}
export function MaterialCalibration({ profile, volumeCm3, dimensions, onApply }: Props) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [raw, setRaw] = useState('')
  const [finished, setFinished] = useState('')
  const material = materialForCalculation(profile)
  if (materialFitIssue(material, volumeCm3, dimensions)) return null
  function close() { setOpen(false); setRaw(''); setFinished(''); trigger.current?.focus({ preventScroll: true }) }
  const correction = measuredCorrection(material, volumeCm3, dimensions, Number(raw), Number(finished))
  const invalidWeight = (raw !== '' && !positiveFinite(Number(raw))) || (finished !== '' && !positiveFinite(Number(finished)))
  return <div className="material-calibration">
    <Button ref={trigger} type="button" variant="outline" aria-expanded={open} onClick={() => open ? close() : setOpen(true)}>{text.calibrateMaterial}</Button>
    {open && <form onSubmit={event => {
      event.preventDefault()
      if (correction === null) return
      onApply({ ...profile, weightErrorPercent: correction })
      close()
    }}>
      <strong>{profile.name}</strong>
      <NumberField label={text.rawWeight} unit={text.weightUnit} value={raw} change={setRaw} />
      <NumberField label={text.finishedWeight} unit={text.weightUnit} value={finished} change={setFinished} />
      <p aria-live="polite">{text.newCorrection} {correction === null ? text.missingValue : formatCorrectionPercent(correction) + text.percentUnit}</p>
      {invalidWeight && <p className="weight-input-error" role="alert">{text.invalidPositiveNumber}</p>}
      <div className="material-actions"><Button type="button" variant="outline" onClick={close}>{text.cancel}</Button>
        <Button type="submit" disabled={correction === null}>{text.applyCorrection}</Button></div>
    </form>}
  </div>
}

