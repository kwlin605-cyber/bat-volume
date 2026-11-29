import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { MaterialProfile } from '../src/domain/material-profile'
import type { CloudWood } from '../src/domain/material-sync'
import type { Submission } from '../src/services/weighing-storage'

function service() {
  type Cells = (string | number)[][]
  const tables = new Map<string, Cells>()
  const accesses: string[] = []
  function sheet(name: string) {
    accesses.push(name)
    const rows = tables.get(name)
    if (!rows) return null
    return { getLastRow: () => rows.length, getRange: (row: number, col: number, count: number, width: number) => ({
      getValues: () => rows.slice(row - 1, row - 1 + count).map(r => r.slice(col - 1, col - 1 + width)),
      setValues: (values: Cells) => values.forEach((r, i) => { rows[row - 1 + i] = [...r] }),
    }) }
  }
  const book = { getSheetByName: sheet, insertSheet: (name: string) => { tables.set(name, []); return sheet(name) } }
  const api = runInNewContext(readFileSync('apps-script/sync.gs','utf8') +
    '\n;({doGet,writeMaterial,saveWeighings,readWeighings})', {
    PropertiesService: { getScriptProperties: () => ({getProperty: () => 'book'}) },
    SpreadsheetApp: { openById: () => book, flush() {} }, Utilities: { getUuid: randomUUID },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: {JSON: 'json'}, createTextOutput: (body: string) => ({setMimeType: () => JSON.parse(body)}) },
  }) as { doGet: () => {schema: number; materials: CloudWood[]}; writeMaterial: (p: MaterialProfile, base: string | null) => { saved?: CloudWood; conflict?: true }
    saveWeighings: (s: Submission) => {id: string; count: number}; readWeighings: (before?: number) => {items: {wood: MaterialProfile; rawG: number; volumeCm3: number}[]; before: number | null} }
  return { api, tables, accesses }
}

const maple: MaterialProfile = { id:'a', name:'楓木', diameterCm:7.1, lengthCm:94, weightG:null, referenceDensity:null, weightErrorPercent:2 }
describe('deployed Apps Script data contracts', () => {
  it('public reads expose only the current material settings and leave an empty sheet untouched', () => {
    const {api, tables, accesses} = service()
    expect(api.doGet()).toEqual({schema:1, materials:[]})
    expect(tables.size).toBe(0)
    api.writeMaterial({...maple, ...{ privateNote:'private' }}, null)
    accesses.length = 0
    expect(api.doGet().materials[0].profile).not.toHaveProperty('privateNote')
    expect(accesses).toEqual(['木料設定'])
    tables.get('木料設定')![0][0] = 'unknown header'
    expect(() => api.doGet()).toThrow()
  })
  it('rejects concurrent overwrites and reuses the immutable matching version on revert', () => {
    const {api, tables} = service()
    const first = api.writeMaterial(maple,null).saved!
    const second = api.writeMaterial({...maple,lengthCm:95},first.version).saved!
    expect(api.writeMaterial({...maple,lengthCm:96},first.version)).toEqual({conflict:true})
    expect(api.writeMaterial({...maple,id:'b'},null)).toEqual({conflict:true})
    expect(api.writeMaterial(maple,second.version).saved!.version).toBe(first.version)
    expect(tables.get('木料設定')).toHaveLength(3)
    expect(api.doGet().materials).toEqual([first])
  })
  it('retries a four-stick submission exactly once and reads original dimensions and uncorrected measurements', () => {
    const {api,tables} = service()
    const version = api.writeMaterial(maple,null).saved!.version
    const entry = {stage:'whole' as const, rawG:2200, processedG:910, volumeCm3:1516.6109999999999}
    const submission = {id:randomUUID(),version,entries:[entry,entry,{...entry,stage:'trimmed' as const,volumeCm3:1260.15},entry]}
    const first = api.saveWeighings(submission)
    expect(api.saveWeighings(submission)).toEqual(first)
    expect(() => api.saveWeighings({...submission,entries:[entry]})).toThrow()
    expect(() => api.saveWeighings({...submission,entries:[{...entry,rawG:1000},entry,entry,entry]})).toThrow()
    expect(tables.get('體積')).toHaveLength(3)
    expect(tables.get('秤重紀錄')).toHaveLength(5)
    api.writeMaterial({...maple,lengthCm:96},version)
    const page = api.readWeighings()
    expect(page.before).toBeNull()
    expect(page.items).toHaveLength(4)
    expect(page.items[0]).toMatchObject({ ...entry, wood:{name:'楓木',lengthCm:94} })
  })
})
