import { useEffect, useRef, useState } from 'react'
import type { MaterialProfile } from '../../domain/material-profile'
import { emptyRows, prepareMeasurements, type Stage, type StageVolumes, type StockPosition, type WeighingRow } from '../../domain/weighing'
import { text } from '../../i18n/zh-TW'
import { formatVolume } from '../../lib/format'
import { readDraft, readHistory, stageSubmission, type Submission, withDraft, writeDraft, type HistoryItem } from '../../services/weighing-storage'
import { Button } from '../../components/ui/button'
import type { AnalysisEntry } from '../../services/analysis-state'

import { readCloudHistory, type CloudHistoryItem } from '../../services/cloud-weighing'
import type { WeighingFeedback } from '../../hooks/use-weighing-sync'
import { SheetConnectionError } from '../../services/google-sheet'

const stageText = { whole: text.wholeStage, trimmed: text.trimmedStage }
type Props = { token?: string; woodVersion?: string; feedback: Record<string, WeighingFeedback>; retry: () => void; expire: () => void; login: () => void; wood: MaterialProfile; entry: AnalysisEntry; width: number; position: StockPosition; loadFile: (id: string) => Promise<File | null> }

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
        <strong>{row.wood.name} · {stageText[row.stage]}</strong>
        <span>{row.wood.diameterCm} × {row.wood.lengthCm} {text.centimetreUnit} · {new Date(row.time).toLocaleDateString(text.locale)}</span>
        <span>{text.rawWeight} {row.rawG} {text.weightUnit} · {text.processedMass} {row.processedG} {text.weightUnit} · {formatVolume(row.volumeCm3)} {text.volumeUnit}</span>
      </li>)}
    </ol> : <p>{text.noHistory}</p>}
    {!loading && !failed && nextPage !== null && <button type="button" onClick={() => setPage(nextPage!)}>{text.historyMore}</button>}
  </details>
}

export function WeighingPanel({ wood, entry, width, position, loadFile, token, woodVersion, feedback, retry, expire, login }: Props) {
  const model = entry.origin?.kind === 'preset' ? entry.origin.id : entry.id
  const key = JSON.stringify([model, wood.id])
  const [rows, setRows] = useState(emptyRows)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<Submission>()
  const delivery = pending && feedback[key]?.id === pending.id ? feedback[key] : undefined
  const sending = !!token && delivery?.status === 'sending'
  const [message, setMessage] = useState('')
  const [storageError, setStorageError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const revision = useRef('')
  const mounted = useRef(false)
  const [volumes, setVolumes] = useState<StageVolumes | null>(null)
  useEffect(() => {
    let live = true
    mounted.current = true
    withDraft(key, () => readDraft(key)).then(draft => { if (live) { revision.current = draft.revision; setRows(draft.rows); setPending(draft.submission); setReady(true) } })
      .catch(() => { if (live) setStorageError(text.localWriteFailed) })
    return () => { live = false; mounted.current = false }
  }, [key])
  useEffect(() => {
    let live = true
    let worker: Worker | undefined
    const unknown = { whole: null, trimmed: null }
    setVolumes(null)
    loadFile(entry.id).then(file => {
      if (!live) return
      if (!file) { setVolumes(unknown); return }
      worker = new Worker(new URL('../../workers/weighing.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = e => { if (live) setVolumes(e.data); worker?.terminate() }
      worker.onerror = () => { if (live) setVolumes(unknown); worker?.terminate() }
      worker.postMessage({ file, wood, width, position })
    }).catch(() => { if (live) setVolumes(unknown) })
    return () => { live = false; worker?.terminate() }
  }, [loadFile, entry.id, wood, width, position])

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
      revision.current = await writeDraft(key, revision.current, next)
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
    if (pending) { if (token) retry(); else login(); return }
    if (!volumes || busy) return
    const result = prepareMeasurements(rows, volumes)
    if (!result.measurements) { setMessage(text[result.error]); return }
    if (!woodVersion) { setMessage(text.recordNeedsWood); return }
    setBusy(true)
    try {
      await withDraft(key, async () => {
        const draft = await stageSubmission(key, revision.current, rows, woodVersion, result.measurements)
        revision.current = draft.revision
        retry()
        if (mounted.current) { setPending(draft.submission); setMessage(text.recordPending) }
      })
    } catch (error) { failure(error) }
    finally { if (mounted.current) setBusy(false) }
  }
  return <section className="weigh-panel" aria-label={text.weighing}>
    <h3>{text.weighing} · {wood.name}</h3>
    {volumes && <dl className="weigh-volumes" aria-label={text.stageVolume}>{(['whole', 'trimmed'] as const).map(stage => <div key={stage}>
      <dt>{stageText[stage]}</dt><dd>{volumes[stage] === null ? text.missingValue : formatVolume(volumes[stage]) + ' ' + text.volumeUnit}</dd>
    </div>)}</dl>}
    <fieldset disabled={!ready || busy || !!pending}>
      {rows.map((row, i) => <div className="weigh-row" key={i} role="group" aria-label={text.recordRow(i + 1)}>
        <strong>{text.recordRow(i + 1)}</strong>
        <label>{text.rawWeight} ({text.weightUnit})<input type="number" min="0" step="any" inputMode="decimal" value={row.raw} onChange={e => edit(i, { raw: e.target.value })} /></label>
        <label>{text.processStage}<select value={row.stage} onChange={e => edit(i, { stage: e.target.value as Stage })}>
          <option value="whole">{text.wholeStage}</option><option value="trimmed">{text.trimmedStage}</option>
        </select></label>
        <label>{text.processedMass} ({text.weightUnit})<input type="number" min="0" step="any" inputMode="decimal" value={row.processed} onChange={e => edit(i, { processed: e.target.value })} /></label>
      </div>)}
    </fieldset>
    <Button type="button" disabled={!ready || busy || sending || (!pending && !volumes)} onClick={save}>{pending ? text.syncRetry : text.saveMeasurements}</Button>
    {!token && <p>{text.recordNeedsLogin} <button type="button" onClick={login}>{text.syncLogin}</button></p>}
    <p role="status">{pending
      ? (sending ? text.syncLabels.checking : delivery?.status === 'failed' ? text.recordRetry : text.recordPending)
      : message}</p>
    {storageError && <p role="alert">{storageError}</p>}
    {token && <><History refresh={refresh} token={token} expire={expire} /><History refresh={refresh} expire={expire} /></>}
  </section>
}
