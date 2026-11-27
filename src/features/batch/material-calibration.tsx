import { useState } from 'react'
import { text } from '../../i18n/zh-TW'
import { measuredCorrection, materialFitIssue, type BatSize } from '../../domain/weight'
import { materialForCalculation, type MaterialProfile } from '../../domain/material-profile'
import { formatCoordinate } from '../../lib/format'
import { NumberField } from './material-number-field'

interface Props {
  profile: MaterialProfile
  volumeCm3: number
  dimensions: BatSize
  onApply: (profile: MaterialProfile) => void
}
export function MaterialCalibration({ profile, volumeCm3, dimensions, onApply }: Props) {
  const [open, setOpen] = useState(false)
  const [raw, setRaw] = useState('')
  const [finished, setFinished] = useState('')
  const material = materialForCalculation(profile)
  if (materialFitIssue(material, volumeCm3, dimensions)) return null
  function close() { setOpen(false); setRaw(''); setFinished('') }
  const correction = measuredCorrection(material, volumeCm3, dimensions, Number(raw), Number(finished))
  return <div className="material-calibration">
    <button type="button" className="material-settings-button" aria-expanded={open} onClick={() => open ? close() : setOpen(true)}>{text.calibrateMaterial}</button>
    {open && <form onSubmit={event => {
      event.preventDefault()
      if (correction === null) return
      onApply({ ...profile, weightErrorPercent: correction })
      close()
    }}>
      <strong>{profile.name}</strong>
      <NumberField label={text.rawWeight} unit={text.weightUnit} value={raw} change={setRaw} />
      <NumberField label={text.finishedWeight} unit={text.weightUnit} value={finished} change={setFinished} />
      <p aria-live="polite">{text.newCorrection} {correction === null ? text.missingValue : formatCoordinate(correction) + text.percentUnit}</p>
      <div className="material-actions"><button type="button" onClick={close}>{text.cancel}</button>
        <button type="submit" disabled={correction === null}>{text.applyCorrection}</button></div>
    </form>}
  </div>
}

