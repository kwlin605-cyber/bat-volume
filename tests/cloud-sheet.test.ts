import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { createHash, randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { MaterialProfile } from '../src/domain/material-profile'
import type { CloudWood } from '../src/domain/material-sync'
import { deleteCloudWood, readCloudWoods, writeCloudWood } from '../src/services/cloud-materials'
import { readCloudHistory, sendSubmission, type CloudHistoryItem } from '../src/services/cloud-weighing'
import type { Submission } from '../src/services/weighing-storage'

function service() {
  type Cells = (string | number | Date)[][]
  const tables = new Map<string, Cells>()
  const accesses: string[] = []
  function sheet(name: string) {
    accesses.push(name)
    const rows = tables.get(name)
    if (!rows) return null
    return { deleteRow: (row: number) => rows.splice(row-1,1), getMaxRows: () => Math.max(1000,rows.length), getLastRow: () => rows.length, getRange: (row: number, col: number, count: number, width: number) => ({
      createTextFinder: (query: string) => ({
        findAll: () => rows.slice(row-1, row-1+count).flatMap((values,i) =>
          String(values[col-1]).includes(query) ? [{getRow: () => row+i}] : []),
      }),
      setNumberFormats() {},
      getValues: () => Array.from({length:count}, (_, i) => Array.from({length:width}, (_, j) => rows[row-1+i]?.[col-1+j] ?? '')),
      setValues: (values: Cells) => values.forEach((r, i) => {
        const dest = rows[row - 1 + i] ??= []
        r.forEach((v,j) => { dest[col - 1 + j] = v })
      }),
    }) }
  }
  const book = { getSheetByName: sheet, insertSheet: (name: string) => { tables.set(name, []); return sheet(name) } }
  const api = runInNewContext(readFileSync('apps-script/sync.gs','utf8') +
    '\n;({doGet,deleteMaterial,readMaterialsV3,writeMaterialV3,saveWeighingsV2,readWeighingsV2})', {
    PropertiesService: { getScriptProperties: () => ({getProperty: () => 'book'}) },
    SpreadsheetApp: { openById: () => book, flush() {} }, Utilities: { getUuid: randomUUID, DigestAlgorithm:{SHA_256:'sha256'}, Charset:{UTF_8:'utf8'},
      computeDigest: (algorithm: string, value: string) => createHash(algorithm).update(value).digest(),
      base64EncodeWebSafe: (value: Buffer) => value.toString('base64url') },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: {JSON: 'json'}, createTextOutput: (body: string) => ({setMimeType: () => JSON.parse(body)}) },
  }) as { doGet: () => {schema: number; materials: CloudWood[]}; readMaterialsV3: () => CloudWood[]; writeMaterialV3: (p: MaterialProfile, base: string | null) => { saved?: CloudWood; conflict?: true }
    deleteMaterial: (id:string, version:string | null, name:string) => {deleted?:true;conflict?:true}
    saveWeighingsV2: (s: Submission) => {id: string; count: number}; readWeighingsV2: (before?: number) => {items: CloudHistoryItem[]; before: number | null} }
  return { api, tables, accesses }
}

const maple: MaterialProfile = { id:'a', name:'楓木', diameterCm:7.1, lengthCm:94, referenceDensity:null, weightErrorPercent:2 }
describe('deployed Apps Script data contracts', () => {
  it('public reads expose only the current material settings and leave an empty sheet untouched', () => {
    const {api, tables, accesses} = service()
    expect(api.doGet()).toEqual({schema:3, materials:[]})
    expect(tables.size).toBe(0)
    api.writeMaterialV3({...maple, ...{ privateNote:'private', wholeAllowanceMm:0.5, trimmedAllowanceMm:0.2, insetPercent:4 }}, null)
    accesses.length = 0
    expect(api.doGet().materials[0].profile).not.toHaveProperty('privateNote')
    expect(api.doGet().materials[0].profile).toEqual(maple)
    expect(accesses).toEqual(['木料設定','木料設定'])
    tables.get('木料設定')![0][0] = 'unknown header'
    expect(() => api.doGet()).toThrow()
  })
  it('round trips browser requests through the public and private script entry points', async () => {
    const {api} = service()
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, options) => {
      if (!options?.body) return Response.json(api.doGet())
      const call = JSON.parse(String(options.body))
      if (!Object.hasOwn(api, call.function)) throw Error('Unknown RPC: ' + call.function)
      const result = Reflect.apply(api[call.function as keyof typeof api], null, call.parameters ?? [])
      return Response.json({done:true,response:{result}})
    })
    try {
      const saved = await writeCloudWood('owner', {localId:'device',profile:maple,expected:null})
      expect(await readCloudWoods()).toEqual([saved])
      expect(await readCloudWoods('owner')).toEqual([saved])
      const entry = {rawG:2200,whole:null,trimmed:{weightG:850,volumeCm3:1260.150556493297}}
      await sendSubmission('owner',{id:randomUUID(),time:1000,wood:{materialId:maple.id,diameterCm:7.1,lengthCm:94},entries:[entry]})
      if (!saved || saved === 'deleted') throw Error('missing wood')
      expect(await deleteCloudWood('owner', maple.id, saved.version, maple.name)).toBe(true)
      const history = await readCloudHistory('owner')
      expect(history.items).toHaveLength(1)
      expect(history.items[0]).toMatchObject({...entry,wood:{name:maple.name},time:1000})
    } finally { fetch.mockRestore() }
  })
  it('rejects concurrent overwrites and reuses the immutable matching version on revert', () => {
    const {api, tables} = service()
    const first = api.writeMaterialV3(maple,null).saved!
    const second = api.writeMaterialV3({...maple,lengthCm:95},first.version).saved!
    expect(api.writeMaterialV3({...maple,lengthCm:96},first.version)).toEqual({conflict:true})
    expect(api.writeMaterialV3({...maple,id:'b'},null)).toEqual({conflict:true})
    expect(api.writeMaterialV3(maple,second.version).saved!.version).toBe(first.version)
    expect(tables.get('木料設定')).toHaveLength(2)
    expect(tables.get('秤重用木料')).toHaveLength(1)
    expect(tables.get('木料設定')![1]).toEqual(['楓木',7.1,94,'',2,'a'])
    expect(api.doGet().materials).toEqual([first])
  })
  it('retries a four-stick submission exactly once and reads original dimensions and uncorrected measurements', () => {
    const {api,tables} = service()
    const version = api.writeMaterialV3(maple,null).saved!.version
    const whole = {weightG:910,volumeCm3:1516.6109999999999}
    const trimmed = {weightG:870,volumeCm3:1260.15}
    const entry = {rawG:2200, whole, trimmed}
    const submission = {id:randomUUID(),time:1764464400000,wood:{materialId:'a',diameterCm:7.1,lengthCm:94},
      entries:[entry,{...entry,trimmed:null},{...entry,whole:null},entry]}
    // Another device renamed and resized the wood while this submission was offline.
    api.writeMaterialV3({...maple,name:'新楓木',lengthCm:96},version)
    const first = api.saveWeighingsV2(submission)
    expect(api.saveWeighingsV2(submission)).toEqual(first)
    expect(() => api.saveWeighingsV2({...submission,entries:[entry]})).toThrow()
    expect(() => api.saveWeighingsV2({...submission,entries:[{...entry,rawG:1000},entry,entry,entry]})).toThrow()
    expect(tables.get('體積')).toHaveLength(3)
    expect(tables.get('秤重紀錄')).toHaveLength(5)
    expect(tables.get('秤重用木料')![1].slice(0,3)).toEqual(['a',7.1,94])
    const data = tables.get('秤重紀錄')!
    expect(data[2][3]).toBe('')
    expect(data[2][6]).toBe('')
    expect(data[3][2]).toBe('')
    expect(data[3][5]).toBe('')
    expect(data[1][4]).toBe(data[4][4])
    const page = api.readWeighingsV2()
    expect(page.items[0].time).toBe(submission.time)
    expect(page.before).toBeNull()
    expect(page.items).toHaveLength(4)
    expect(page.items[0]).toMatchObject({ ...entry, wood:{name:'新楓木',lengthCm:94} })
  })
  it('keeps deleted IDs separate from specifications and accepts late measurements under the last name', () => {
    const {api,tables} = service()
    const first = api.writeMaterialV3(maple, null).saved!
    const renamed = api.writeMaterialV3({...maple,name:'舊料'}, first.version).saved!
    expect(api.deleteMaterial('a', first.version, maple.name)).toEqual({conflict:true})
    expect(api.deleteMaterial('a', renamed.version, 'stale')).toEqual({deleted:true})
    expect(api.deleteMaterial('a', renamed.version, 'stale')).toEqual({deleted:true})
    const other = api.writeMaterialV3({...maple,id:'b',name:'舊料'}, null).saved!
    expect(api.writeMaterialV3(maple, null)).toEqual({deleted:true})
    api.deleteMaterial('b', other.version, 'stale')
    const table = tables.get('秤重用木料')!
    expect([...tables.keys()]).toEqual(['木料設定','秤重紀錄','秤重用木料','體積'])
    expect(api.doGet().materials).toEqual([])
    expect(table.map(row => row.slice(5))).toEqual([['已刪除木料編號','最後名稱'],['a','舊料'],['b','舊料']])
    const submission = {id:randomUUID(),time:2000,wood:{materialId:'a',diameterCm:7.1,lengthCm:94},
      entries:[{rawG:2000,whole:null,trimmed:{weightG:870,volumeCm3:1260.15}}]}
    expect(() => api.saveWeighingsV2({...submission,wood:{...submission.wood,materialId:'missing'}})).toThrow()
    for (const lengthCm of [94,95,96]) api.saveWeighingsV2({...submission,id:randomUUID(),wood:{...submission.wood,lengthCm}})
    expect(table.slice(1).map(row => row.slice(0,3))).toEqual([94,95,96].map(n => ['a',7.1,n]))
    const third = api.writeMaterialV3({...maple,id:'c'}, null).saved!
    api.deleteMaterial('c',third.version,maple.name)
    expect(table[3].slice(5)).toEqual(['c',maple.name])
    expect(table[3][2]).toBe(96)
    expect(api.readWeighingsV2().items.map(item => item.wood.name)).toEqual(['舊料','舊料','舊料'])
  })
  it('can finish a deletion interrupted after archiving the name', () => {
    const {api,tables} = service()
    const wood = api.writeMaterialV3(maple, null).saved!
    const active = tables.get('木料設定')!
    const remove = vi.spyOn(active, 'splice').mockImplementationOnce(() => { throw Error('write interrupted') })
    expect(() => api.deleteMaterial(maple.id, wood.version, maple.name)).toThrow('write interrupted')
    remove.mockRestore()
    expect(api.writeMaterialV3({...maple,name:'改名'},wood.version)).toEqual({deleted:true})
    expect(api.deleteMaterial(maple.id, wood.version, maple.name)).toEqual({deleted:true})
    expect(tables.get('秤重用木料')).toHaveLength(2)
    expect(api.doGet().materials).toEqual([])
  })
  it('reuses measured sizes after a revert and rejects an unmatched original table without writing', () => {
    const {api,tables} = service()
    tables.set('木料設定',[['版本','更新順序','木料資料']])
    expect(() => api.writeMaterialV3(maple,null)).toThrow()
    expect([...tables.keys()]).toEqual(['木料設定'])
    tables.clear()
    api.writeMaterialV3(maple,null)
    const submission = {id:randomUUID(),time:2000,wood:{materialId:'a',diameterCm:7.1,lengthCm:94},
      entries:[{rawG:2000,whole:null,trimmed:{weightG:870,volumeCm3:1260.15}}]}
    api.saveWeighingsV2(submission)
    api.saveWeighingsV2({...submission,id:randomUUID(),wood:{...submission.wood,lengthCm:96}})
    api.saveWeighingsV2({...submission,id:randomUUID()})
    expect(tables.get('秤重用木料')).toHaveLength(3)
    expect(tables.get('體積')).toHaveLength(2)
    expect(tables.get('秤重紀錄')).toHaveLength(4)
    expect(() => api.saveWeighingsV2({...submission,id:randomUUID(),entries:[{rawG:2000,whole:null,trimmed:null}]})).toThrow()
  })
})
