import { Button } from '../../components/ui/button'
import { NumberField } from './material-number-field'
import { useState } from 'react'
import { text } from '../../i18n/zh-TW'
import { cylinderVolumeCm3, type MaterialProfile } from '../../domain/material-profile'
import { positiveFinite, validWeightError } from '../../domain/weight'
import { formatCorrectionPercent, formatVolume } from '../../lib/format'

interface MaterialSettingsFormProps {
  profile: MaterialProfile | null
  profiles: readonly MaterialProfile[]
  onApply: (profile: MaterialProfile) => string | void
  onDelete?: (profile: MaterialProfile) => Promise<string | undefined>
  onDismiss: () => void
}

export function MaterialSettingsForm({ profile, profiles, onApply, onDelete, onDismiss }: MaterialSettingsFormProps) {
  const [name, setName] = useState(profile?.name ?? '')
  const [diameter, setDiameter] = useState(profile?.diameterCm.toString() ?? '')
  const [length, setLength] = useState(profile?.lengthCm.toString() ?? '')
  const [editedError, setWeightError] = useState<string | null>(null)
  const originalError = profile?.weightErrorPercent ?? 0
  const weightError = editedError ?? formatCorrectionPercent(originalError)
  const correction = editedError === null ? originalError : Number(editedError)
  const [density, setDensity] = useState(profile?.referenceDensity?.toString() ?? '')
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  async function remove() {
    if (!profile || !onDelete || deleting) return
    setDeleting(true)
    try {
      const issue = await onDelete(profile)
      if (issue) setError(issue)
      else onDismiss()
    } finally { setDeleting(false) }
  }
  const volume = cylinderVolumeCm3(Number(diameter), Number(length))
  const referenceDensity = density === '' ? null : Number(density)

  function apply() {
    if (!name.trim()) { setError(text.materialNameRequired); return }
    if (profiles.some(item => item.id !== profile?.id && item.name === name.trim())) { setError(text.duplicateMaterialName); return }
    if (volume === null || (referenceDensity !== null && !positiveFinite(referenceDensity))) {
      setError(text.invalidPositiveNumber); return
    }
    if (!validWeightError(correction)) { setError(text.invalidWeightError); return }
    const issue = onApply({
      id: profile?.id ?? crypto.randomUUID(), name: name.trim(), diameterCm: Number(diameter), lengthCm: Number(length),
      weightErrorPercent: correction, referenceDensity,
    })
    if (issue) setError(issue)
  }

  if (confirming && profile) return <section className="wood-delete-confirm">
    <p>{text.confirmDeleteMaterial(profile.name)}</p>
    {error && <p role="alert" className="weight-input-error">{error}</p>}
    <div className="material-actions">
      <Button type="button" variant="outline" autoFocus disabled={deleting} onClick={() => { setConfirming(false); setError('') }}>{text.cancel}</Button>
      <Button type="button" disabled={deleting} onClick={remove}>{deleting ? text.deletingMaterial : text.confirmDelete}</Button>
    </div>
  </section>
  return <form onChange={() => setError('')} onSubmit={event => { event.preventDefault(); apply() }}>
    <label className="material-field"><span>{text.materialName}</span><div>
      <input value={name} onChange={event => setName(event.target.value)} />
    </div></label>
    <NumberField label={text.stockDiameter} unit={text.centimetreUnit} value={diameter} change={setDiameter} />
    <NumberField label={text.stockLength} unit={text.centimetreUnit} value={length} change={setLength} />
    {volume !== null && <p className="effective-density">{text.materialVolume} {formatVolume(volume)} {text.volumeUnit}</p>}
    <NumberField signed label={text.measuredWeightError} unit={text.percentUnit} value={weightError} change={setWeightError} />
    <details className="material-optional"><summary>{text.optionalEstimates}</summary>
      <NumberField label={text.referenceDensity} unit={text.densityUnit} value={density} change={setDensity} optional />
    </details>
    {error && <p className="weight-input-error" role="alert">{error}</p>}
    <div className="material-actions"><Button type="button" variant="outline" onClick={onDismiss}>{text.cancel}</Button><Button type="submit">{profile ? text.saveMaterial : text.saveAndUseMaterial}</Button></div>
    {profile && onDelete && <Button className="wood-delete" type="button" variant="ghost" onClick={() => { setConfirming(true); setError('') }}>{text.deleteMaterial}</Button>}
  </form>
}
