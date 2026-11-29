import { emptyRows, type Measurement, type WeighingRow } from '../domain/weighing'
import type { MaterialProfile } from '../domain/material-profile'

interface Draft { revision: string; rows: WeighingRow[] }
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

// All lookups and inserts share the caller's write transaction, including across tabs.
function useStoredId(store: IDBObjectStore, index: string, key: IDBValidKey, value: object, use: (id: number) => void) {
  const find = store.index(index).getKey(key)
  find.onsuccess = () => {
    if (find.result !== undefined) { use(Number(find.result)); return }
    const add = store.add(value)
    add.onsuccess = () => use(Number(add.result))
  }
}

// Compare and change the draft in the same transaction as any history writes.
// A stale tab cannot save twice, and a failed save cannot clear the four rows.
async function changeDraft(key: string, revision: string, rows: WeighingRow[], save?: { wood: MaterialProfile; entries: Measurement[] }): Promise<string> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(save ? ['drafts', 'woods', 'volumes', 'records'] : ['drafts'], 'readwrite')
    const drafts = tx.objectStore('drafts')
    const get = drafts.get(key)
    const next = crypto.randomUUID()
    let conflict = false
    get.onsuccess = () => {
      if ((get.result?.revision ?? '') !== revision) { conflict = true; tx.abort(); return }
      if (save) {
        const { id, name, diameterCm, lengthCm } = save.wood
        const time = Date.now()
        const wood = { materialId: id, name, diameterCm, lengthCm }
        useStoredId(tx.objectStore('woods'), 'spec', [id, name, diameterCm, lengthCm], wood, woodId => {
          // Resolve each distinct, unrounded volume once before appending the four rows in input order.
          const ids = new Map<number, number>()
          const volumes = new Set(save.entries.map(entry => entry.volumeCm3))
          for (const cm3 of volumes) useStoredId(tx.objectStore('volumes'), 'cm3', cm3, { cm3 }, volumeId => {
            ids.set(cm3, volumeId)
            if (ids.size !== volumes.size) return
            for (const { volumeCm3, ...weights } of save.entries) {
              tx.objectStore('records').add({ ...weights, time, woodId, volumeId: ids.get(volumeCm3) })
            }
          })
        })
      }
      drafts.put({ revision: next, rows }, key)
    }
    tx.oncomplete = () => resolve(next)
    tx.onabort = () => reject(new Error(conflict ? 'draftConflict' : 'localWriteFailed'))
  })
}
export const writeDraft = (key: string, revision: string, rows: WeighingRow[]) => changeDraft(key, revision, rows)
export const saveMeasurements = (key: string, revision: string, wood: MaterialProfile, entries: Measurement[]) =>
  changeDraft(key, revision, emptyRows(), { wood, entries })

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
