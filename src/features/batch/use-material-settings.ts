import { fromGrams, toGrams, type WeightUnit } from '../../domain/weight-unit'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { positiveFinite } from '../../domain/weight'
import { materialStorage, publicMaterialKey } from '../../config/weight'
import { materialForCalculation, selectAvailableProfile, type MaterialProfile } from '../../domain/material-profile'
import { differingFields, editMaterial, reconcileMaterials, type MaterialState, type WoodDifference } from '../../domain/material-sync'
import { readPublicLibrary, readMaterialState, saveMaterialLibrary } from '../../services/material-storage'
import { deleteCloudWood, readCloudWoods, writeCloudWood } from '../../services/cloud-materials'
import { SheetConnectionError } from '../../services/google-sheet'
import { text } from '../../i18n/zh-TW'

function loadPublic() {
  try { return readPublicLibrary(localStorage) } catch { return selectAvailableProfile([], null) }
}
function withoutProfile(state: MaterialState, id: string): MaterialState {
  const bases = { ...state.bases }
  delete bases[id]
  return { ...selectAvailableProfile(state.profiles.filter(p => p.id !== id), state.selectedId), bases }
}
function load() {
  try { return readMaterialState(localStorage) }
  catch { return { state: { profiles: [], bases: {}, selectedId: null } as MaterialState, ownerDevice: false, unavailable: true } }
}
type Reason = 'open' | 'save' | 'login' | 'retry' | 'delete'
export type SyncStatus = 'checking' | 'local' | 'pending' | 'choose' | 'ready' | 'login' | 'failed'

export function useMaterialSettings(token: string | undefined, notify: (message: string) => void, expire: () => void) {
  const [data, setData] = useState(load)
  const latest = useRef(data)
  const [catalog, setCatalog] = useState(loadPublic)
  const [catalogUnavailable, setCatalogUnavailable] = useState(false)
  const publicRef = useRef(catalog)
  const publish = useCallback((profiles: MaterialProfile[], preferred = publicRef.current.selectedId) => {
    const shared = selectAvailableProfile(profiles, preferred)
    publicRef.current = shared
    setCatalog(shared)
    try {
      localStorage.setItem(publicMaterialKey, JSON.stringify(shared))
      setCatalogUnavailable(false)
    } catch { setCatalogUnavailable(true) }
  }, [])
  const [errorText, setErrorText] = useState('')
  const [status, setStatus] = useState<SyncStatus>('checking')
  const [differences, setDifferences] = useState<WoodDifference[]>([])
  const [review, setReview] = useState(false)
  const [emptyCloud, setEmptyCloud] = useState(false)
  const access = useRef(token)
  access.current = token
  const live = useRef(false)
  const sequence = useRef(0)
  const queue = useRef(Promise.resolve())
  const persist = useCallback((state: MaterialState, ownerDevice = latest.current.ownerDevice) => {
    let saved = false
    try { saved = saveMaterialLibrary(localStorage, state, state.bases, ownerDevice) } catch { /* device storage unavailable */ }
    latest.current = saved ? { state, ownerDevice, unavailable: false } : { ...latest.current, unavailable: true }
    setData(latest.current)
    return saved
  }, [])

  // Storage events can arrive after a network response or a user click in another tab.
  const currentDevice = useCallback(() => {
    const disk = load()
    return disk.unavailable ? latest.current : disk
  }, [])

  const sync = useCallback((reason: Reason) => {
    const id = ++sequence.current
    const key = access.current
    const active = () => live.current && sequence.current === id && key === access.current
    const job = async () => {
      if (!active()) return
      setStatus('checking'); setErrorText('')
      try {
        let cloud = await readCloudWoods(key)
        if (!active()) return
        publish(cloud.map(w => w.profile))
        if (!key) {
          setDifferences([]); setReview(false); setStatus('ready'); notify(text.toastSynced)
          return
        }
        let wrote = false
        for (let pass = 0; pass < 3; pass++) {
          if (!active()) return
          const device = currentDevice()
          const plan = reconcileMaterials(device.state, cloud)
          if (reason === 'login' && pass === 0) {
            const preferred = plan.state.profiles.find(p => plan.state.bases[p.id]?.profile.id === publicRef.current.selectedId)
            if (preferred && (!device.state.selectedId || device.state.bases[device.state.selectedId])) plan.state.selectedId = preferred.id
          }
          if (!persist(plan.state, true)) { setStatus('failed'); return }
          setDifferences(plan.differences); setEmptyCloud(!cloud.length)
          if (plan.changes.length) {
            let raced = false
            for (const change of plan.changes) {
              if (!active()) return
              const saved = await writeCloudWood(key, change)
              if (!active()) return
              if (saved === 'deleted') {
                if (!persist(withoutProfile(currentDevice().state, change.localId))) { setStatus('failed'); return }
                raced = true
                break
              }
              if (!saved) {
                if (cloud.some(w => w.profile.id !== change.profile.id && w.profile.name === change.profile.name)) {
                  setErrorText(text.duplicateMaterialName); setStatus('pending')
                  return
                }
                raced = true
                break
              }
              // A second local edit may have arrived while the write was in flight.
              wrote = true
              const current = currentDevice().state
              if (!persist({ ...current, bases: { ...current.bases, [change.localId]: saved } })) { setStatus('failed'); return }
              const index = cloud.findIndex(w => w.profile.id === saved.profile.id)
              cloud = index < 0 ? [...cloud, saved] : cloud.map((w, i) => i === index ? saved : w)
              if (current.selectedId === change.localId) publish(cloud.map(w => w.profile), saved.profile.id)
            }
            if (raced) cloud = await readCloudWoods(key)
            if (active()) publish(cloud.map(w => w.profile))
            continue
          }
          if (plan.differences.length) {
            setStatus('choose')
            if (reason === 'login' || reason === 'retry' || reason === 'save') setReview(true)
            if (reason === 'save') notify(wrote ? text.toastSavedCloud : text.toastSaved)
          } else {
            setStatus('ready'); setReview(false)
            if (reason !== 'delete') notify(reason === 'save' && wrote ? text.toastSavedCloud : text.toastSynced)
          }
          return
        }
        if (active()) setStatus('failed')
      } catch (error) {
        if (!active()) return
        setErrorText(error instanceof SheetConnectionError ? text.sheetIssues[error.issue] : text.sheetIssues.network)
        const current = latest.current.state
        const dirty = current.profiles.some(p => !current.bases[p.id] || differingFields(p, current.bases[p.id]!.profile).length)
        if (key && error instanceof SheetConnectionError && ['expired','account'].includes(error.issue)) {
          expire(); setStatus('login')
        } else setStatus(key && dirty ? 'pending' : 'local')
        if (reason === 'save' && !latest.current.unavailable) notify(text.toastSaved)
      }
    }
    queue.current = queue.current.then(job, job)
    return queue.current
  }, [currentDevice, expire, notify, persist, publish])

  useEffect(() => {
    live.current = true
    void sync(token ? 'login' : 'open')
    const online = () => void sync('retry')
    const storage = (e: StorageEvent) => {
      if (e.key === publicMaterialKey) {
        publicRef.current = loadPublic(); setCatalog(publicRef.current)
        return
      }
      if (!access.current || e.key !== materialStorage.key) return
      latest.current = load(); setData(latest.current)
      // Another tab already performs its own network verification.
      setStatus('local'); setReview(false)
    }
    window.addEventListener('online', online)
    window.addEventListener('storage', storage)
    return () => {
      live.current = false; ++sequence.current
      window.removeEventListener('online', online); window.removeEventListener('storage', storage)
    }
  }, [token, sync])

  function applyProfile(profile: MaterialProfile, original: MaterialProfile | null) {
    if (!access.current) return text.syncLogin
    const device = currentDevice()
    const existing = device.state.profiles.find(p => p.id === profile.id)
    if (original && (!existing || differingFields(original, existing).length)) return text.materialEditConflict
    if (device.state.profiles.some(p => p.id !== profile.id && p.name === profile.name)) return text.duplicateMaterialName
    if (!persist(editMaterial(device.state, profile, true))) { setStatus('failed'); return text.storageUnavailable }
    void sync('save')
  }
  function selectProfile(id: string) {
    if (!access.current) { publish(publicRef.current.profiles, id); return }
    const current = currentDevice().state
    if (current.profiles.some(p => p.id === id) && persist({ ...current, selectedId: id })) {
      const remoteId = current.bases[id]?.profile.id
      if (remoteId) publish(publicRef.current.profiles, remoteId)
    }
  }
  function decide(choices: { item: WoodDifference; useLocal: boolean }[]) {
    if (!access.current) return
    const current = currentDevice().state
    const bases = { ...current.bases }
    const profiles = [...current.profiles]
    for (const { item, useLocal } of choices) {
      const i = profiles.findIndex(p => p.id === item.local.id)
      if (i < 0 || differingFields(profiles[i], item.local).length) continue
      bases[item.local.id] = item.remote ?? null
      if (!useLocal && item.remote) profiles[i] = { ...item.remote.profile, id: item.local.id }
    }
    if (persist({ ...current, profiles, bases })) void sync(choices.some(c => c.useLocal) ? 'save' : 'retry')
  }
  async function deleteProfile(original: MaterialProfile): Promise<string | undefined> {
    const key = access.current
    if (!key) return text.syncLogin
    const run = async () => {
      if (access.current !== key || !live.current) return text.syncLogin
      const state = currentDevice().state
      const current = state.profiles.find(p => p.id === original.id)
      if (!current || differingFields(original, current).length) return text.materialEditConflict
      const base = state.bases[current.id]
      const remoteId = base?.profile.id ?? current.id
      try {
        if (!await deleteCloudWood(key, remoteId, base?.version ?? null, current.name)) {
          void sync('retry')
          return text.materialEditConflict
        }
        if (!live.current || access.current !== key) return text.syncLogin
        publish(publicRef.current.profiles.filter(p => p.id !== remoteId))
        if (!persist(withoutProfile(currentDevice().state, current.id))) return text.storageUnavailable
        notify(text.materialDeleted)
        void sync('delete')
      } catch (error) {
        if (access.current === key && error instanceof SheetConnectionError && ['expired','account'].includes(error.issue)) expire()
        return error instanceof SheetConnectionError ? text.sheetIssues[error.issue] : text.sheetIssues.network
      }
    }
    const result = queue.current.then(run, run)
    queue.current = result.then(() => {})
    return result
  }
  const library = token ? data.state : catalog
  const selected = library.profiles.find(p => p.id === library.selectedId) ?? null
  const [trial, setTrial] = useState<{ id: string; input: string; unit: WeightUnit } | null>(null)
  const current = selected && selected.id === trial?.id ? trial : null
  const grams = current ? toGrams(Number(current.input), current.unit) : null
  const trialWeightG = positiveFinite(grams) ? grams : null
  const material = useMemo(() => materialForCalculation(selected, trialWeightG), [selected, trialWeightG])
  function trialValue(unit: WeightUnit) {
    if (!current) return ''
    if (current.unit === unit) return current.input
    return trialWeightG === null ? '' : String(fromGrams(trialWeightG, unit))
  }
  function setTrialInput(input: string, unit: WeightUnit = 'g') {
    if (selected) setTrial({ id: selected.id, input, unit })
  }
  return { material, trialInput: trialValue('g'), trialOz: trialValue('oz'), setTrialInput, profiles: library.profiles, deleteProfile, selected, applyProfile, selectProfile, bases: data.state.bases,
    storageUnavailable: data.unavailable || catalogUnavailable, status, differences, emptyCloud, review, errorText,
    dismiss: () => setReview(false), retry: () => void sync('retry'), decide }
}
