import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { positiveFinite } from '../../domain/weight'
import { materialStorage } from '../../config/weight'
import { materialForCalculation, type MaterialProfile } from '../../domain/material-profile'
import { differingFields, editMaterial, reconcileMaterials, type MaterialState, type WoodDifference } from '../../domain/material-sync'
import { readMaterialState, saveMaterialLibrary } from '../../services/material-storage'
import { readCloudWoods, writeCloudWood } from '../../services/cloud-materials'
import { SheetConnectionError } from '../../services/google-sheet'
import { text } from '../../i18n/zh-TW'

function load() {
  try { return readMaterialState(localStorage) }
  catch { return { state: { profiles: [], bases: {}, selectedId: null } as MaterialState, ownerDevice: false, unavailable: true } }
}
type Reason = 'open' | 'save' | 'login' | 'retry'
export type SyncStatus = 'checking' | 'local' | 'pending' | 'choose' | 'ready' | 'login' | 'failed'

export function useMaterialSettings(token: string | undefined, notify: (message: string) => void, expire: () => void) {
  const [data, setData] = useState(load)
  const latest = useRef(data)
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
    const active = () => live.current && sequence.current === id
    const job = async () => {
      if (!active()) return
      const key = access.current
      setStatus('checking'); setErrorText('')
      try {
        let cloud = await readCloudWoods(key)
        let wrote = false
        for (let pass = 0; pass < 3; pass++) {
          if (!active()) return
          const device = currentDevice()
          const plan = reconcileMaterials(device.state, cloud)
          if (!persist(plan.state, device.ownerDevice || !!key)) { setStatus('failed'); return }
          setDifferences(plan.differences); setEmptyCloud(!cloud.length)
          if (key && plan.changes.length) {
            let raced = false
            for (const change of plan.changes) {
              if (!active()) return
              const saved = await writeCloudWood(key, change)
              if (!live.current) return
              if (!saved) { raced = true; break }
              // A second local edit may have arrived while the write was in flight.
              wrote = true
              const current = currentDevice().state
              if (!persist({ ...current, bases: { ...current.bases, [change.localId]: saved } })) { setStatus('failed'); return }
              cloud = [...cloud.filter(w => w.profile.id !== saved.profile.id), saved]
            }
            if (raced) cloud = await readCloudWoods(key)
            continue
          }
          if (plan.differences.length || plan.changes.length) {
            setStatus(key ? 'choose' : 'pending')
            if (key && (reason === 'login' || reason === 'retry' || reason === 'save')) setReview(true)
            if (reason === 'save') notify(wrote ? text.toastSavedCloud : text.toastSaved)
          } else {
            setStatus('ready'); setReview(false)
            notify(reason === 'save' && wrote ? text.toastSavedCloud : text.toastSynced)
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
        } else setStatus(dirty ? 'pending' : 'local')
        if (reason === 'save' && !latest.current.unavailable) notify(text.toastSaved)
      }
    }
    queue.current = queue.current.then(job, job)
    return queue.current
  }, [currentDevice, expire, notify, persist])

  useEffect(() => {
    live.current = true
    void sync(token ? 'login' : 'open')
    const online = () => void sync('retry')
    const storage = (e: StorageEvent) => {
      if (e.key !== materialStorage.key) return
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
    const device = currentDevice()
    const existing = device.state.profiles.find(p => p.id === profile.id)
    if (original && (!existing || differingFields(original, existing).length)) return text.materialEditConflict
    if (device.state.profiles.some(p => p.id !== profile.id && p.name === profile.name)) return text.duplicateMaterialName
    if (!persist(editMaterial(device.state, profile, device.ownerDevice))) { setStatus('failed'); return text.storageUnavailable }
    if (!access.current) { ++sequence.current; setStatus('pending'); notify(text.toastSaved); return }
    void sync('save')
  }
  function selectProfile(id: string) {
    const current = currentDevice().state
    if (current.profiles.some(p => p.id === id)) persist({ ...current, selectedId: id })
  }
  function decide(choices: { item: WoodDifference; useLocal: boolean }[]) {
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
  const selected = data.state.profiles.find(p => p.id === data.state.selectedId) ?? null
  const [trial, setTrial] = useState<{ id: string; input: string } | null>(null)
  const trialInput = selected && trial?.id === selected.id ? trial.input : ''
  const parsed = Number(trialInput)
  const trialWeightG = positiveFinite(parsed) ? parsed : null
  const material = useMemo(() => materialForCalculation(selected, trialWeightG), [selected, trialWeightG])
  const setTrialInput = (input: string) => { if (selected) setTrial({ id: selected.id, input }) }
  return { material, trialInput, setTrialInput, profiles: data.state.profiles, selected, applyProfile, selectProfile, bases: data.state.bases,
    ownerDevice: data.ownerDevice, storageUnavailable: data.unavailable, status, differences, emptyCloud, review, errorText,
    dismiss: () => setReview(false), retry: () => void sync('retry'), decide }
}
