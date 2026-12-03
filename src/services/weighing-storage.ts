import type { ProcessingSettings } from '../domain/processing-settings'
import type { MaterialProfile } from '../domain/material-profile'
import { emptyRows, type StockPosition, type Measurement, type Stage, type WeighingRow, type WoodDimensions } from '../domain/weighing'

export interface Submission { id: string; time: number; wood: WoodDimensions; entries: Measurement[] }
export interface DraftMaterial { wood: MaterialProfile; materialId: string; width: number; position: StockPosition; processing?: ProcessingSettings }
interface Draft { keepHiddenRows?: boolean; material?: DraftMaterial; revision: string; rows: WeighingRow[]; submission?: Submission; legacyPending?: boolean }
interface StoredMeasurement { id: number; time: number; woodId: number; volumeId: number; stage: Stage; rawG: number; processedG: number }
export interface HistoryItem extends Measurement { id: number; time: number; wood: WoodDimensions & { name: string } }
interface LegacyRow { raw: string; processed: string; stage: Stage }
interface StoredDraft {
  keepHiddenRows?: boolean
  material?: DraftMaterial
  revision: string
  rows: (WeighingRow | LegacyRow)[]
  submission?: Submission | { version: string }
}
function unpackDraft(stored?: StoredDraft): Draft {
  if (!stored) return { revision: '', rows: emptyRows() }
  const rows = stored.rows.map(row => 'stage' in row
    ? { raw: row.raw, whole: '', trimmed: '', [row.stage]: row.processed }
    : row)
  if (stored.submission && 'version' in stored.submission) return { revision: stored.revision, rows, legacyPending: true }
  return { revision: stored.revision, rows, keepHiddenRows: stored.keepHiddenRows, material: stored.material, submission: stored.submission }
}

// Reopening a panel in the same tab waits for edits from its previous instance.
const operations = new Map<string, Promise<unknown>>()
export function withDraft<T>(key: string, action: () => Promise<T>): Promise<T> {
  const previous = operations.get(key) ?? Promise.resolve()
  const operation = previous.then(action, action)
  operations.set(key, operation)
  const release = () => { if (operations.get(key) === operation) operations.delete(key) }
  void operation.then(release, release)
  return operation
}
let opening: Promise<IDBDatabase> | undefined
function database(): Promise<IDBDatabase> {
  if (!opening) opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('bat-volume.weighing', 1)
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore('drafts')
      db.createObjectStore('woods', { autoIncrement: true }).createIndex('spec', ['materialId', 'name', 'diameterCm', 'lengthCm'], { unique: true })
      db.createObjectStore('volumes', { autoIncrement: true }).createIndex('cm3', 'cm3', { unique: true })
      db.createObjectStore('records', { keyPath: 'id', autoIncrement: true })
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => { db.close(); opening = undefined }
      resolve(db)
    }
    request.onerror = () => reject(request.error)
  }).catch(error => { opening = undefined; throw error })
  return opening
}

export async function readDraft(key: string): Promise<Draft> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const get = db.transaction('drafts').objectStore('drafts').get(key)
    get.onsuccess = () => resolve(unpackDraft(get.result))
    get.onerror = () => reject(get.error)
  })
}

export async function draftsForModel(model: string): Promise<DraftMaterial[]> {
  // A material refresh can unmount an input while its final keystroke is still queued.
  await Promise.allSettled([...operations.values()])
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('drafts')
    const range = tx.objectStore('drafts').openCursor()
    const materials: DraftMaterial[] = []
    range.onsuccess = () => {
      const cursor = range.result
      if (!cursor) return
      const draft = unpackDraft(cursor.value)
      if (draft.material && (cursor.key === JSON.stringify([model, draft.material.materialId]) || cursor.key === JSON.stringify([model, draft.material.wood.id])) &&
          draft.rows.some(row => row.raw || row.whole || row.trimmed)) materials.push(draft.material)
      cursor.continue()
    }
    tx.oncomplete = () => resolve(materials)
    tx.onabort = () => reject(tx.error)
  })
}
export async function pendingDraftKeys(): Promise<string[]> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('drafts')
    const cursor = tx.objectStore('drafts').openCursor()
    const keys: string[] = []
    cursor.onsuccess = () => {
      const row = cursor.result
      if (!row) return
      if ((row.value as StoredDraft).submission && 'wood' in row.value.submission) keys.push(String(row.key))
      row.continue()
    }
    tx.oncomplete = () => resolve(keys)
    tx.onabort = () => reject(tx.error)
  })
}

// The intent and original four rows share one durable record. An uncertain API reply
// is retried with the identical payload, even after reopening or from another tab.
async function changeDraft(key: string, revision: string, action: (draft: Draft) => Draft): Promise<Draft> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('drafts', 'readwrite')
    const drafts = tx.objectStore('drafts')
    const get = drafts.get(key)
    let next: Draft, conflict = false
    get.onsuccess = () => {
      const current = unpackDraft(get.result)
      if (current.revision !== revision) { conflict = true; tx.abort(); return }
      try { next = action(current) } catch { conflict = true; tx.abort(); return }
      drafts.put(next, key)
    }
    tx.oncomplete = () => resolve(next)
    tx.onabort = () => reject(new Error(conflict ? 'draftConflict' : 'localWriteFailed'))
  })
}
export async function writeDraft(key: string, revision: string, rows: WeighingRow[], material?: DraftMaterial) {
  const next = await changeDraft(key, revision, current => {
    if (current.submission || current.legacyPending) throw Error()
    return { revision: crypto.randomUUID(), rows, material }
  })
  return next.revision
}
export function stageSubmission(key: string, revision: string, rows: WeighingRow[], wood: WoodDimensions, entries: Measurement[], showTrimmed = true) {
  return changeDraft(key, revision, current => {
    if (current.legacyPending) throw Error()
    return current.submission ? current : {
      revision: crypto.randomUUID(), rows, material: current.material, keepHiddenRows: !showTrimmed, submission: { id: crypto.randomUUID(), time: Math.floor(Date.now() / 1000) * 1000, wood, entries },
    }
  })
}
export function recoverLegacyDraft(key: string, revision: string) {
  return changeDraft(key, revision, current => {
    if (!current.legacyPending) throw Error()
    return { revision: crypto.randomUUID(), rows: current.rows }
  })
}
export function confirmSubmission(key: string, revision: string, id: string) {
  return changeDraft(key, revision, current => {
    if (current.submission?.id !== id) throw Error()
    const cleared = emptyRows()
    const rows = current.keepHiddenRows ? current.rows.map((row, i) => row.trimmed ? row : cleared[i]) : cleared
    return { revision: crypto.randomUUID(), rows, material: current.material }
  })
}

export async function readHistory(before?: number): Promise<HistoryItem[]> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['records', 'woods', 'volumes'])
    const request = tx.objectStore('records').openCursor(before === undefined ? null : IDBKeyRange.upperBound(before, true), 'prev')
    const result: HistoryItem[] = []
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor || result.length >= 25) return
      const record = cursor.value as StoredMeasurement
      const wood = tx.objectStore('woods').get(record.woodId)
      const volume = tx.objectStore('volumes').get(record.volumeId)
      volume.onsuccess = () => {
        result.push({ id: record.id, time: record.time, rawG: record.rawG, wood: wood.result, whole: null, trimmed: null,
          [record.stage]: { weightG: record.processedG, volumeCm3: volume.result.cm3 } })
        cursor.continue()
      }
    }
    tx.oncomplete = () => resolve(result)
    tx.onabort = () => reject(tx.error)
  })
}
