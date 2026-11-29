import { stages } from '../domain/weighing'
import { positiveFinite } from '../domain/weight'
import { runSheet, SheetConnectionError } from './google-sheet'
import type { HistoryItem, Submission } from './weighing-storage'

export type CloudHistoryItem = Omit<HistoryItem, 'id' | 'wood'> & {id: string; wood: Omit<HistoryItem['wood'], 'materialId'>}
export async function readCloudHistory(token: string, before?: number) {
  const result = await runSheet(token, 'readWeighingsV2', [before ?? null]) as {items: CloudHistoryItem[]; before: number | null} | null
  if (!result || !Array.isArray(result.items) || !(result.before === null || Number.isSafeInteger(result.before))
    || !result.items.every(r => r && typeof r.id === 'string' && positiveFinite(r.time) && positiveFinite(r.rawG)
      && stages.some(stage => r[stage] != null)
      && stages.every(stage => r[stage] === null || (r[stage] && positiveFinite(r[stage].weightG) && positiveFinite(r[stage].volumeCm3)))
      && r.wood && typeof r.wood.name === 'string' && positiveFinite(r.wood.diameterCm) && positiveFinite(r.wood.lengthCm))) {
    throw new SheetConnectionError('script')
  }
  return result
}
export async function sendSubmission(token: string, pending: Submission) {
  const ack = await runSheet(token, 'saveWeighingsV2', [pending]) as {id: string; count: number} | null
  if (ack?.id !== pending.id || ack.count !== pending.entries.length) throw new SheetConnectionError('script')
}
