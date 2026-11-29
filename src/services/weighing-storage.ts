import { emptyRows, type Measurement, type WeighingRow } from '../domain/weighing'

export interface Submission { id: string; version: string; entries: Measurement[] }
interface Draft { revision: string; rows: WeighingRow[]; submission?: Submission }
interface WoodSpec { materialId: string; name: string; diameterCm: number; lengthCm: number }
interface StoredMeasurement extends Omit<Measurement, 'volumeCm3'> { id: number; time: number; woodId: number; volumeId: number }
export interface HistoryItem extends Measurement { id: number; time: number; wood: WoodSpec }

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
    get.onsuccess = () => resolve(get.result ?? { revision: '', rows: emptyRows() })
    get.onerror = () => reject(get.error)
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
      if ((row.value as Draft).submission) keys.push(String(row.key))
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
      const current: Draft = get.result ?? { revision: '', rows: emptyRows() }
      if (current.revision !== revision) { conflict = true; tx.abort(); return }
      try { next = action(current) } catch { conflict = true; tx.abort(); return }
      drafts.put(next, key)
    }
    tx.oncomplete = () => resolve(next)
    tx.onabort = () => reject(new Error(conflict ? 'draftConflict' : 'localWriteFailed'))
  })
}
export async function writeDraft(key: string, revision: string, rows: WeighingRow[]) {
  const next = await changeDraft(key, revision, current => {
    if (current.submission) throw Error()
    return { revision: crypto.randomUUID(), rows }
  })
  return next.revision
}
export function stageSubmission(key: string, revision: string, rows: WeighingRow[], version: string, entries: Measurement[]) {
  return changeDraft(key, revision, current => current.submission ? current : {
    revision: crypto.randomUUID(), rows, submission: { id: crypto.randomUUID(), version, entries },
  })
}
export function confirmSubmission(key: string, revision: string, id: string) {
  return changeDraft(key, revision, current => {
    if (current.submission?.id !== id) throw Error()
    return { revision: crypto.randomUUID(), rows: emptyRows() }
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
        result.push({ ...record, wood: wood.result, volumeCm3: volume.result.cm3 })
        cursor.continue()
      }
    }
    tx.oncomplete = () => resolve(result)
    tx.onabort = () => reject(tx.error)
  })
}
