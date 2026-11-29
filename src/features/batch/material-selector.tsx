import { Button } from '../../components/ui/button'
import type { MaterialProfile } from '../../domain/material-profile'
import { text } from '../../i18n/zh-TW'

export function MaterialSelector({ profiles, selected, onSelect, onEdit, onAdd }: {
  profiles: readonly MaterialProfile[]; selected: MaterialProfile | null
  onSelect: (id: string) => void; onEdit: () => void; onAdd: () => void
}) {
  return <div className="material-picker">
    {selected ? <label>{text.currentMaterial}
      <select value={selected.id} onChange={event => {
        const id = event.target.value
        if (id === 'add') onAdd()
        else if (id === 'edit') onEdit()
        else onSelect(id)
      }}>
        {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
        <option value="edit">{text.editMaterial}</option>
        <option value="add">{text.newMaterial}</option>
      </select>
    </label> : <Button type="button" variant="outline" onClick={onAdd}>{text.newMaterial}</Button>}
  </div>
}

