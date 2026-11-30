import { Check, ChevronDown, Plus } from 'lucide-react'
import { useId, type RefObject } from 'react'
import { Button } from '../../components/ui/button'
import type { MaterialProfile } from '../../domain/material-profile'
import { text } from '../../i18n/zh-TW'

interface Props {
  profiles: readonly MaterialProfile[]
  selected: MaterialProfile | null
  mobile: boolean
  expanded: boolean
  canEdit: boolean
  disabled: boolean
  toggleRef: RefObject<HTMLButtonElement | null>
  onToggle: () => void
  onSelect: (id: string) => void
  onEdit: (profile: MaterialProfile | null, opener: HTMLButtonElement) => void
}

export function MaterialSelector({ profiles, selected, mobile, expanded, canEdit, disabled, toggleRef, onToggle, onSelect, onEdit }: Props) {
  const listId = useId()
  const add = canEdit && <Button variant="outline" type="button" disabled={disabled} onClick={event => onEdit(null, event.currentTarget)}>
    <Plus aria-hidden="true" />{selected ? text.newMaterial : text.firstMaterial}
  </Button>
  return <div className="wood-library">
    {mobile && selected && <Button type="button" variant="outline" className="wood-disclosure" ref={toggleRef}
      aria-expanded={expanded} aria-controls={listId} onClick={onToggle}>
      <span>{text.currentMaterialName(selected.name)}</span><ChevronDown aria-hidden="true" />
    </Button>}
    {!mobile && <div className="wood-library-heading"><h3>{text.materialLibrary}</h3>{add}</div>}
    <div id={listId} hidden={mobile && !!selected && !expanded}>
      {!profiles.length && !canEdit && <p>{text.emptyPublicMaterials}</p>}
      {profiles.map(profile => <div className="wood-row" key={profile.id}>
        <Button type="button" variant="ghost" className="wood-choice" disabled={disabled}
          aria-pressed={profile.id === selected?.id} onClick={() => onSelect(profile.id)}>
          <span>{profile.name}<small>{text.materialSize(profile.diameterCm, profile.lengthCm)}</small></span>
          {profile.id === selected?.id && <Check aria-hidden="true" />}
        </Button>
        {canEdit && <Button type="button" variant="outline" disabled={disabled} aria-label={text.editNamedMaterial(profile.name)}
          onClick={event => onEdit(profile, event.currentTarget)}>{text.editMaterial}</Button>}
      </div>)}
      {mobile && add}
    </div>
  </div>
}
