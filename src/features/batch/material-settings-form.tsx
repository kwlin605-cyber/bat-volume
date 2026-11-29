import { Button } from '../../components/ui/button'
import { NumberField } from './material-number-field'
import { useState } from 'react'
import { text } from '../../i18n/zh-TW'
import { cylinderVolumeCm3, type MaterialProfile } from '../../domain/material-profile'
import { positiveFinite, validWeightError } from '../../domain/weight'
import { formatCoordinate, formatCorrectionPercent, formatVolume } from '../../lib/format'

interface MaterialSettingsFormProps {
  profile: MaterialProfile | null
  profiles: readonly MaterialProfile[]
  onApply: (profile: MaterialProfile) => string | void
  onDismiss: () => void
}

export function MaterialSettingsForm({ profile, profiles, onApply, onDismiss }: MaterialSettingsFormProps) {
  const [name, setName] = useState(profile?.name ?? '')
  const [diameter, setDiameter] = useState(profile?.diameterCm.toString() ?? '')
  const [length, setLength] = useState(profile?.lengthCm.toString() ?? '')
  const [editedError, setWeightError] = useState<string | null>(null)
  const originalError = profile?.weightErrorPercent ?? 0
  const weightError = editedError ?? formatCorrectionPercent(originalError)
  const correction = editedError === null ? originalError : Number(editedError)
  const [density, setDensity] = useState(profile?.referenceDensity?.toString() ?? '')
  const [weight, setWeight] = useState(profile?.weightG?.toString() ?? '')
  const [whole, setWhole] = useState(String(profile?.wholeAllowanceMm ?? 0))
  const [trimmed, setTrimmed] = useState(String(profile?.trimmedAllowanceMm ?? 0))
  const [inset, setInset] = useState(String(profile?.insetPercent ?? 3))
  const [error, setError] = useState('')
  const volume = cylinderVolumeCm3(Number(diameter), Number(length))
  const weightG = weight === '' ? null : Number(weight)
  const referenceDensity = density === '' ? null : Number(density)

  function apply() {
    if (!name.trim()) { setError(text.materialNameRequired); return }
    if (profiles.some(item => item.id !== profile?.id && item.name === name.trim())) { setError(text.duplicateMaterialName); return }
    if (volume === null || (weightG !== null && !positiveFinite(weightG)) || (referenceDensity !== null && !positiveFinite(referenceDensity))) {
      setError(text.invalidPositiveNumber); return
    }
    if (!validWeightError(correction)) { setError(text.invalidWeightError); return }
    if ([whole, trimmed, inset].some(v => !v.trim() || !Number.isFinite(Number(v)) || Number(v) < 0) || Number(inset) > 50) {
      setError(text.invalidAllowances); return
    }
    const issue = onApply({
      id: profile?.id ?? crypto.randomUUID(), name: name.trim(), diameterCm: Number(diameter), lengthCm: Number(length),
      wholeAllowanceMm: Number(whole), trimmedAllowanceMm: Number(trimmed), insetPercent: Number(inset),
      weightErrorPercent: correction, weightG, referenceDensity,
    })
    if (issue) setError(issue)
  }

  return <form onChange={() => setError('')} onSubmit={event => { event.preventDefault(); apply() }}>
    <label className="material-field"><span>{text.materialName}</span><div>
      <input value={name} onChange={event => setName(event.target.value)} />
    </div></label>
    <NumberField label={text.stockDiameter} unit={text.centimetreUnit} value={diameter} change={setDiameter} />
    <NumberField label={text.stockLength} unit={text.centimetreUnit} value={length} change={setLength} />
    {volume !== null && <p className="effective-density">{text.materialVolume} {formatVolume(volume)} {text.volumeUnit}</p>}
    <NumberField signed label={text.measuredWeightError} unit={text.percentUnit} value={weightError} change={setWeightError} />
    <NumberField label={text.wholeAllowance} unit={text.millimetreUnit} value={whole} change={setWhole} />
    <NumberField label={text.trimmedAllowance} unit={text.millimetreUnit} value={trimmed} change={setTrimmed} />
    <NumberField label={text.selectionInset} unit={text.percentUnit} value={inset} change={setInset} />
    <details className="material-optional"><summary>{text.optionalEstimates}</summary>
      <NumberField label={text.referenceDensity} unit={text.densityUnit} value={density} change={setDensity} optional />
      <NumberField label={text.materialWeight} unit={text.weightUnit} value={weight} change={setWeight} optional />
      {volume !== null && positiveFinite(weightG) && <p className="effective-density">{text.densityInUse} {formatCoordinate(weightG / volume)} {text.densityUnit}</p>}
    </details>
    {error && <p className="weight-input-error" role="alert">{error}</p>}
    <div className="material-actions"><Button type="button" variant="outline" onClick={onDismiss}>{text.cancel}</Button><Button type="submit">{profile ? text.saveMaterial : text.saveAndUseMaterial}</Button></div>
  </form>
}
