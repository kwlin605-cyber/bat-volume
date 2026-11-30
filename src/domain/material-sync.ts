import { saveProfile, selectAvailableProfile, validMaterialProfile, type MaterialLibrary, type MaterialProfile } from './material-profile'

export const materialFields = ['name', 'diameterCm', 'lengthCm', 'weightErrorPercent', 'wholeAllowanceMm', 'trimmedAllowanceMm', 'insetPercent', 'referenceDensity'] as const
export type MaterialField = typeof materialFields[number]
export interface CloudWood { version: string; profile: MaterialProfile }
// Keys are device-local IDs so selections and weighing drafts survive a same-name import.
export interface MaterialState extends MaterialLibrary { bases: Record<string, CloudWood | null> }
export interface WoodDifference { local: MaterialProfile; remote?: CloudWood; fields: MaterialField[] }
export interface WoodChange { localId: string; profile: MaterialProfile; expected: string | null }

export function materialValue(profile: MaterialProfile, field: MaterialField) {
  return profile[field] ?? (field === 'insetPercent' ? 3 : field === 'wholeAllowanceMm' || field === 'trimmedAllowanceMm' ? 0 : null)
}
export function differingFields(a: MaterialProfile, b: MaterialProfile) {
  return materialFields.filter(field => materialValue(a, field) !== materialValue(b, field))
}
export function validCloudWoods(input: unknown): input is CloudWood[] {
  if (!Array.isArray(input) || !input.every(v => v && typeof v.version === 'string' && v.version && validMaterialProfile(v.profile))) return false
  return new Set(input.map(v => v.profile.id)).size === input.length && new Set(input.map(v => v.profile.name)).size === input.length
}
export function reconcileMaterials(current: MaterialState, cloud: CloudWood[]) {
  const bases = { ...current.bases }
  const profiles: MaterialProfile[] = []
  const used = new Set<string>()
  const differences: WoodDifference[] = []
  const changes: WoodChange[] = []
  const bound = new Set(Object.values(bases).flatMap(base => base ? [base.profile.id] : []))
  for (const local of current.profiles) {
    const base = bases[local.id]
    const remote = cloud.find(r => r.profile.id === (base?.profile.id ?? local.id))
      ?? (base === undefined ? cloud.find(r => !bound.has(r.profile.id) && !used.has(r.profile.id) && r.profile.name === local.name) : undefined)
    if (remote) used.add(remote.profile.id)
    if (!remote) {
      if (base) { delete bases[local.id]; continue }
      profiles.push(local)
      if (base === null) changes.push({ localId: local.id, profile: local, expected: null })
      else differences.push({ local, fields: [] })
      continue
    }
    const fields = differingFields(local, remote.profile)
    if (!fields.length || (base && !differingFields(local, base.profile).length)) {
      profiles.push({ ...remote.profile, id: local.id })
      bases[local.id] = remote
    } else {
      profiles.push(local)
      if (base && base.version === remote.version && !differingFields(base.profile, remote.profile).length) changes.push({ localId: local.id, profile: { ...local, id: remote.profile.id }, expected: remote.version })
      else differences.push({ local, remote, fields })
    }
  }
  for (const remote of cloud) {
    if (used.has(remote.profile.id)) continue
    profiles.push(remote.profile)
    bases[remote.profile.id] = remote
  }
  return { state: { ...selectAvailableProfile(profiles, current.selectedId), bases }, differences, changes }
}
export function editMaterial(state: MaterialState, profile: MaterialProfile, ownerDevice: boolean): MaterialState {
  const next = saveProfile(state, profile)
  const newWood = !state.profiles.some(p => p.id === profile.id)
  return { ...next, bases: newWood && ownerDevice ? { ...state.bases, [profile.id]: null } : state.bases }
}
