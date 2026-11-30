import { describe, expect, it } from 'vitest'
import { materialStorage } from '../src/config/weight'
import { editMaterial, reconcileMaterials, type CloudWood, type MaterialState } from '../src/domain/material-sync'
import { readMaterialState, saveMaterialLibrary } from '../src/services/material-storage'

const maple = { id: 'local', name: '楓木', diameterCm: 7.1, lengthCm: 94, referenceDensity: null, weightErrorPercent: 2 }
const cloud: CloudWood = { version: 'original', profile: { ...maple, id: 'remote', insetPercent: 3, wholeAllowanceMm: 0 } }
const first: MaterialState = { profiles: [maple], bases: {}, selectedId: maple.id }
const synced = reconcileMaterials(first, [cloud]).state

describe('木料同步', () => {
  it('keeps local materials and requests permission for an empty sheet', () => {
    const plan = reconcileMaterials(first, [])
    expect(plan.state).toEqual(first)
    expect(plan.changes).toEqual([])
    expect(plan.differences.map(d => d.local)).toEqual([maple])
  })
  it('matches equivalent settings by name without replacing device IDs or requesting a choice', () => {
    const birch = { version: 'other', profile: { ...maple, name: '樺木', id: 'other' } }
    const plan = reconcileMaterials(first, [birch, cloud])
    expect(plan.state.selectedId).toBe(maple.id)
    expect(plan.state.profiles.map(p => p.id)).toEqual(['local', 'other'])
    expect(plan.state.bases.local).toEqual(cloud)
    expect(plan.differences).toEqual([])
    expect(plan.changes).toEqual([])
  })
  it('retains offline edits and their last shared version after a reload', () => {
    const state = editMaterial(synced, { ...maple, lengthCm: 100 }, true)
    const map = new Map<string,string>()
    const store = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k,v) } }
    expect(saveMaterialLibrary(store, state, state.bases, true)).toBe(true)
    const reopened = readMaterialState(store)
    expect(reopened.ownerDevice).toBe(true)
    const plan = reconcileMaterials(reopened.state, [cloud])
    expect(plan.state.profiles[0].lengthCm).toBe(100)
    expect(plan.changes).toEqual([{localId: 'local', expected:'original', profile: {...maple, lengthCm:100, id:'remote'}}])
    const other = { ...cloud, version: 'v2', profile: { ...cloud.profile, lengthCm: 96 } }
    const conflict = reconcileMaterials(reopened.state, [other])
    expect(conflict.differences[0].fields).toEqual(['lengthCm'])
    expect(conflict.changes).toEqual([])
    expect(reconcileMaterials(synced, [other]).state.profiles[0].lengthCm).toBe(96)
    expect(reconcileMaterials(state, [{ ...other, profile: { ...other.profile, lengthCm:100 } }]).differences).toEqual([])
  })
  it('drops older device weights from the current library and synchronization snapshots', () => {
    const legacy = {version:materialStorage.version, library:{profiles:[{...maple,weightG:2000}],selectedId:'local'},
      bases:{local:{ ...cloud, profile:{...cloud.profile,weightG:2000} }},ownerDevice:true}
    let raw = JSON.stringify(legacy)
    const store = {getItem: () => raw, setItem: (_key: string, value: string) => { raw = value }}
    const {state} = readMaterialState(store)
    expect(state.profiles[0]).not.toHaveProperty('weightG')
    expect(state.bases.local?.profile).not.toHaveProperty('weightG')
    expect(saveMaterialLibrary(store,state,legacy.bases,true)).toBe(true)
    expect(raw).not.toContain('weightG')
  })
  it('drops a deleted linked wood even with offline edits and selects the new same-name wood by its own ID', () => {
    const dirty = editMaterial(synced, { ...maple, lengthCm: 100 }, true)
    expect(reconcileMaterials(dirty, [])).toEqual({state:{profiles:[],bases:{},selectedId:null},differences:[],changes:[]})
    const replacement = {...cloud, profile:{...cloud.profile, id:'replacement'}}
    expect(reconcileMaterials(dirty, [replacement]).state).toEqual({
      profiles:[replacement.profile], bases:{replacement}, selectedId:'replacement',
    })
  })
  it('distinguishes consent to add a new wood from a previously unlinked local wood', () => {
    const wood = {...maple, name:'樺木', id:'birch'}
    expect(reconcileMaterials(editMaterial(synced, wood, true), [cloud]).changes[0].expected).toBeNull()
    expect(reconcileMaterials(editMaterial(synced, wood, false), [cloud]).differences[0].local).toEqual(wood)
  })
})
