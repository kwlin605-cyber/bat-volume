import { useEffect, useMemo, useRef, useState } from 'react'
import type { MaterialProfile } from '../../domain/material-profile'
import { emptyRows, prepareMeasurements, rawInputOz, stages, type StageVolumes, type StockPosition, type WeighingRow } from '../../domain/weighing'
import { text } from '../../i18n/zh-TW'
import { formatCoordinate, formatVolume } from '../../lib/format'
import { draftsForModel, type DraftMaterial, readDraft, readHistory, stageSubmission, recoverLegacyDraft, type Submission, withDraft, writeDraft, type HistoryItem } from '../../services/weighing-storage'
import { Button } from '../../components/ui/button'
import type { AnalysisEntry } from '../../services/analysis-state'

import { readCloudHistory, type CloudHistoryItem } from '../../services/cloud-weighing'
import type { WeighingFeedback } from '../../hooks/use-weighing-sync'
import { SheetConnectionError } from '../../services/google-sheet'

const stageText = { whole: text.wholeStage, trimmed: text.trimmedStage }
type Props = { token: string; materialId?: string; feedback: Record<string, WeighingFeedback>; retry: () => void; expire: () => void; wood: MaterialProfile; entry: AnalysisEntry; width: number; position: StockPosition; loadFile: (id: string) => Promise<File | null> }

function History({ refresh, token, expire }: { refresh: number; token?: string; expire: () => void }) {
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState<number>()
  const [items, setItems] = useState<(HistoryItem | CloudHistoryItem)[]>([])
  const [nextPage, setNextPage] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    if (!open) return
    let live = true
    setLoading(true)
    const pending = token ? readCloudHistory(token, page) : readHistory(page).then(items => ({items, before: items.length === 25 ? items.at(-1)!.id : null}))
    pending.then(next => { if (live) { setItems(next.items); setNextPage(next.before); setFailed(false); setLoading(false) } })
      .catch(error => {
        if (!live) return
        setFailed(true); setLoading(false)
        if (error instanceof SheetConnectionError && ['account','expired'].includes(error.issue)) expire()
      })
    return () => { live = false }
  }, [open, page, refresh, token, expire])
  return <details onToggle={e => { setOpen(e.currentTarget.open); if (!e.currentTarget.open) setPage(undefined) }}>
    <summary>{token ? text.cloudHistory : text.localHistory}</summary>
    {loading ? <p role="status">{text.loading}</p> : failed ? <p role="alert">{token ? text.sheetIssues.network : text.localWriteFailed}</p> : items.length ? <ol className="weigh-history">
      {items.map(row => <li key={row.id}>
        <strong>{row.wood.name}</strong>
        <span>{row.wood.diameterCm} × {row.wood.lengthCm} {text.centimetreUnit} · {new Date(row.time).toLocaleDateString(text.locale)}</span>
        <span>{text.rawWeight} {formatCoordinate(row.rawG)} {text.weightUnit}</span>
        {stages.map(stage => row[stage] && <span key={stage}>{stageText[stage]} · {row[stage].weightG} {text.weightUnit} · {formatVolume(row[stage].volumeCm3)} {text.volumeUnit}</span>)}
      </li>)}
    </ol> : <p>{text.noHistory}</p>}
    {!loading && !failed && nextPage !== null && <button type="button" onClick={() => setPage(nextPage!)}>{text.historyMore}</button>}
  </details>
}

function WeighingPanel({ wood, entry, width, position, loadFile, token, materialId, feedback, retry, expire }: Props) {
  const model = entry.origin?.kind === 'preset' ? entry.origin.id : entry.id
  const key = JSON.stringify([model, wood.id])
  const [rows, setRows] = useState(emptyRows)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [legacyPending, setLegacyPending] = useState(false)
  const [pending, setPending] = useState<Submission>()
  const delivery = pending && feedback[key]?.id === pending.id ? feedback[key] : undefined
  const sending = delivery?.status === 'sending'
  const [message, setMessage] = useState('')
  const [storageError, setStorageError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const revision = useRef('')
  const mounted = useRef(false)
  const calculation = useMemo(() => ({ wood, width, position, entryId: entry.id }), [wood, width, position, entry.id])
  const [computed, setComputed] = useState<{ calculation: typeof calculation; volumes: StageVolumes } | null>(null)
  const volumes = computed?.calculation === calculation ? computed.volumes : null
  useEffect(() => {
    let live = true
    mounted.current = true
    withDraft(key, () => readDraft(key)).then(draft => { if (live) { revision.current = draft.revision; setRows(draft.rows); setPending(draft.submission); setLegacyPending(!!draft.legacyPending); setReady(true) } })
      .catch(() => { if (live) setStorageError(text.localWriteFailed) })
    return () => { live = false; mounted.current = false }
  }, [key])
  useEffect(() => {
    let live = true
    let worker: Worker | undefined
    const unknown = { whole: null, trimmed: null }
    const accept = (volumes: StageVolumes) => { if (live) setComputed({ calculation, volumes }) }
    loadFile(calculation.entryId).then(file => {
      if (!live) return
      if (!file) { accept(unknown); return }
      worker = new Worker(new URL('../../workers/weighing.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = e => { accept(e.data); worker?.terminate() }
      worker.onerror = () => { accept(unknown); worker?.terminate() }
      worker.postMessage({ file, wood: calculation.wood, width: calculation.width, position: calculation.position })
    }).catch(() => { accept(unknown) })
    return () => { live = false; worker?.terminate() }
  }, [loadFile, calculation])

  function failure(error: unknown) {
    if (!mounted.current) return
    const conflict = error instanceof Error && error.message === 'draftConflict'
    if (conflict) setReady(false)
    setStorageError(conflict ? text.draftConflict : text.localWriteFailed)
  }
  function edit(index: number, patch: Partial<WeighingRow>) {
    const next = rows.map((row, i) => i === index ? { ...row, ...patch } : row)
    setRows(next); setMessage('')
    void withDraft(key, async () => {
      revision.current = await writeDraft(key, revision.current, next, { wood, materialId: materialId ?? wood.id, width, position })
      if (mounted.current) setStorageError('')
    }).catch(failure)
  }
  useEffect(() => {
    if (delivery?.status !== 'confirmed') return
    let active = true
    void withDraft(key, () => readDraft(key)).then(draft => {
      if (!active) return
      revision.current = draft.revision
      setPending(draft.submission)
      setRows(draft.rows)
      setRefresh(n => n + 1)
      setMessage('')
      setStorageError('')
    }).catch(failure)
    return () => { active = false }
  }, [delivery, key])
  async function save() {
    if (pending) { retry(); return }
    if (!volumes || busy) return
    const result = prepareMeasurements(rows, volumes)
    if (!result.measurements) { setMessage(text[result.error]); return }
    if (!materialId) { setMessage(text.recordNeedsWood); return }
    setBusy(true)
    try {
      await withDraft(key, async () => {
        const draft = await stageSubmission(key, revision.current, rows, { materialId, diameterCm: wood.diameterCm, lengthCm: wood.lengthCm }, result.measurements)
        revision.current = draft.revision
        retry()
        if (mounted.current) { setPending(draft.submission); setMessage(text.recordPending) }
      })
    } catch (error) { failure(error) }
    finally { if (mounted.current) setBusy(false) }
  }
  return <section className="weigh-panel" aria-label={text.weighing}>
    <h3>{wood.name}</h3>
    {volumes && <dl className="weigh-volumes" aria-label={text.stageVolume}>{stages.map(stage => <div key={stage}>
      <dt>{stageText[stage]}</dt><dd>{volumes[stage] === null ? text.missingValue : formatVolume(volumes[stage]) + ' ' + text.volumeUnit}</dd>
    </div>)}</dl>}
    <fieldset disabled={!ready || busy || !!pending || legacyPending}>
      {rows.map((row, i) => <div className="weigh-row" key={i} role="group" aria-label={text.recordRow(i + 1)}>
        <strong>{text.recordRow(i + 1)}</strong>
        <label>{text.rawWeight} ({text.ounceUnit})<input type="number" min="0" step="any" inputMode="decimal" value={rawInputOz(row)} onChange={e => edit(i, { raw: e.target.value, rawUnit: 'oz' })} /></label>
        {stages.map(stage => <label key={stage}>{stage === 'whole' ? text.wholeMass : text.trimmedMass} ({text.weightUnit})
          <input type="number" min="0" step="any" inputMode="decimal" value={row[stage]} onChange={e => edit(i, { [stage]: e.target.value })} />
        </label>)}
      </div>)}
    </fieldset>
    {legacyPending && <p role="alert">{text.legacyDraft} <button type="button" onClick={() => {
      void withDraft(key, () => recoverLegacyDraft(key, revision.current)).then(draft => {
        if (mounted.current) { revision.current = draft.revision; setLegacyPending(false) }
      }).catch(failure)
    }}>{text.restoreDraft}</button></p>}
    <Button type="button" disabled={!ready || busy || legacyPending || sending || (!pending && !volumes)} onClick={save}>{pending ? text.syncRetry : text.saveMeasurements}</Button>
    <p role="status">{pending
      ? (sending ? text.syncLabels.checking : delivery?.status === 'failed' ? text.recordRetry : text.recordPending)
      : message}</p>
    {storageError && <p role="alert">{storageError}</p>}
    <History refresh={refresh} token={token} expire={expire} />
    <History refresh={refresh} expire={expire} />
  </section>
}

type WorkspaceProps = Omit<Props, 'wood'> & {
  selected: MaterialProfile | null
  profiles: readonly MaterialProfile[]
  selectWood: () => void
}

export function WeighingWorkspace({ selected, profiles, selectWood, ...props }: WorkspaceProps) {
  const model = props.entry.origin?.kind === 'preset' ? props.entry.origin.id : props.entry.id
  const [drafts, setDrafts] = useState<DraftMaterial[]>([])
  const [openId, setOpenId] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    draftsForModel(model).then(items => {
      if (active) { setDrafts(items); setFailed(false) }
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [model, profiles, props.feedback])
  const removed = drafts.filter(d => !profiles.some(p => p.id === d.wood.id))
  const draft = removed.find(d => d.wood.id === openId)
  const wood = draft?.wood ?? selected
  return <>
    {removed.length > 0 && <div className="material-actions" role="group" aria-label={text.deletedWoodDraft}>
      <span>{text.deletedWoodDraft}</span>
      {removed.map(item => <Button type="button" variant="outline" key={item.wood.id} aria-pressed={draft === item}
        onClick={() => setOpenId(item.wood.id)}>{item.wood.name} · {text.materialSize(item.wood.diameterCm, item.wood.lengthCm)}</Button>)}
      {draft && <Button type="button" variant="ghost" onClick={() => setOpenId(null)}>{text.returnToCurrentWood}</Button>}
    </div>}
    {failed && <p role="alert">{text.localWriteFailed}</p>}
    {wood ? <WeighingPanel {...props} key={wood.id} wood={wood} materialId={draft?.materialId ?? props.materialId}
      width={draft?.width ?? props.width} position={draft?.position ?? props.position} /> :
      <><Button variant="outline" onClick={selectWood}>{text.selectMaterialFirst}</Button>
        <History refresh={0} token={props.token} expire={props.expire} /></>}
  </>
}
