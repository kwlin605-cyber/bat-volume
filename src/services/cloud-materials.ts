import { googleSheet } from '../config/google-sheet'
import { differingFields, validCloudWoods, type CloudWood, type WoodChange } from '../domain/material-sync'
import { runSheet, SheetConnectionError } from './google-sheet'

export async function readCloudWoods(token?: string): Promise<CloudWood[]> {
  let data: unknown
  if (token) data = await runSheet(token, 'readMaterialsV3')
  else {
    const url = googleSheet.publicMaterialsUrl
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) throw new SheetConnectionError('publicEndpoint')
    const response = await fetch(url, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(20000) })
    if (!response.ok) throw new SheetConnectionError('network')
    const result = await response.json()
    if (result?.schema !== 3) throw new SheetConnectionError('script')
    data = result.materials
  }
  if (!validCloudWoods(data)) throw new SheetConnectionError('script')
  return data
}
export async function writeCloudWood(token: string, change: WoodChange): Promise<CloudWood | null | 'deleted'> {
  const result = await runSheet(token, 'writeMaterialV3', [change.profile, change.expected]) as { saved?: CloudWood; conflict?: boolean; deleted?: boolean } | null
  if (result?.deleted === true) return 'deleted'
  if (result?.conflict === true) return null
  if (!result?.saved || !validCloudWoods([result.saved]) || result.saved.profile.id !== change.profile.id || differingFields(result.saved.profile, change.profile).length) throw new SheetConnectionError('script')
  return result.saved
}

export async function deleteCloudWood(token: string, id: string, expected: string | null, name: string) {
  const result = await runSheet(token, 'deleteMaterial', [id, expected, name]) as { deleted?: boolean; conflict?: boolean } | null
  if (result?.conflict === true) return false
  if (result?.deleted !== true) throw new SheetConnectionError('script')
  return true
}
