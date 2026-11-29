import { useEffect, useRef, useState } from 'react'
import type { MaterialProfile } from '../../domain/material-profile'
import { emptyRows, prepareMeasurements, type Stage, type StageVolumes, type StockPosition, type WeighingRow } from '../../domain/weighing'
import { text } from '../../i18n/zh-TW'
import { formatVolume } from '../../lib/format'
import { readDraft, readHistory, saveMeasurements, withDraft, writeDraft, type HistoryItem } from '../../services/weighing-storage'
import { Button } from '../../components/ui/button'
import type { AnalysisEntry } from '../../services/analysis-state'

const stageText = { whole: text.wholeStage, trimmed: text.trimmedStage }
type Props = { wood: MaterialProfile; entry: AnalysisEntry; width: number; position: StockPosition; loadFile: (id: string) => Promise<File | null> }

function History({ refresh }: { refresh: number }) {
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState<number>()
  const [items, setItems] = useState<HistoryItem[]>([])
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!open) return
    let live = true
    readHistory(page).then(next => { if (live) { setItems(next); setFailed(false) } })
      .catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [open, page, refresh])
  return <details onToggle={e => { setOpen(e.currentTarget.open); if (!e.currentTarget.open) setPage(undefined) }}>
    <summary>{text.recordHistory}</summary>
    {failed ? <p role="alert">{text.localWriteFailed}</p> : items.length ? <ol className="weigh-history">
      {items.map(row => <li key={row.id}>
        <strong>{row.wood.name} · {stageText[row.stage]}</strong>
        <span>{row.wood.diameterCm} × {row.wood.lengthCm} {text.centimetreUnit} · {new Date(row.time).toLocaleDateString(text.locale)}</span>
        <span>{text.rawWeight} {row.rawG} {text.weightUnit} · {text.processedMass} {row.processedG} {text.weightUnit} · {formatVolume(row.volumeCm3)} {text.volumeUnit}</span>
      </li>)}
    </ol> : <p>{text.noHistory}</p>}
    {items.length === 25 && <button type="button" onClick={() => setPage(items.at(-1)!.id)}>{text.historyMore}</button>}
  </details>
}

export function WeighingPanel({ wood, entry, width, position, loadFile }: Props) {
  const model = entry.origin?.kind === 'preset' ? entry.origin.id : entry.id
  const key = JSON.stringify([model, wood.id])
  const [rows, setRows] = useState(emptyRows)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [storageError, setStorageError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const revision = useRef('')
  const mounted = useRef(false)
  const [volumes, setVolumes] = useState<StageVolumes | null>(null)
  useEffect(() => {
    let live = true
    mounted.current = true
    withDraft(key, () => readDraft(key)).then(draft => { if (live) { revision.current = draft.revision; setRows(draft.rows); setReady(true) } })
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
  async function save() {
    if (!volumes || busy) return
    const result = prepareMeasurements(rows, volumes)
    if (!result.measurements) { setMessage(text[result.error]); return }
    setBusy(true)
    try {
      await withDraft(key, async () => {
        revision.current = await saveMeasurements(key, revision.current, wood, result.measurements)
      })
      if (mounted.current) {
        setRows(emptyRows()); setRefresh(n => n + 1); setStorageError('')
        setMessage(text.savedRows(result.measurements.length))
      }
    } catch (error) { failure(error) }
    finally { if (mounted.current) setBusy(false) }
  }
  return <section className="weigh-panel" aria-label={text.weighing}>
    <h3>{text.weighing} · {wood.name}</h3>
    {volumes && <dl className="weigh-volumes" aria-label={text.stageVolume}>{(['whole', 'trimmed'] as const).map(stage => <div key={stage}>
      <dt>{stageText[stage]}</dt><dd>{volumes[stage] === null ? text.missingValue : formatVolume(volumes[stage]) + ' ' + text.volumeUnit}</dd>
    </div>)}</dl>}
    <fieldset disabled={!ready || busy}>
      {rows.map((row, i) => <div className="weigh-row" key={i} role="group" aria-label={text.recordRow(i + 1)}>
        <strong>{text.recordRow(i + 1)}</strong>
        <label>{text.rawWeight} ({text.weightUnit})<input type="number" min="0" step="any" inputMode="decimal" value={row.raw} onChange={e => edit(i, { raw: e.target.value })} /></label>
        <label>{text.processStage}<select value={row.stage} onChange={e => edit(i, { stage: e.target.value as Stage })}>
          <option value="whole">{text.wholeStage}</option><option value="trimmed">{text.trimmedStage}</option>
        </select></label>
        <label>{text.processedMass} ({text.weightUnit})<input type="number" min="0" step="any" inputMode="decimal" value={row.processed} onChange={e => edit(i, { processed: e.target.value })} /></label>
      </div>)}
      <Button type="button" disabled={!volumes} onClick={save}>{text.saveMeasurements}</Button>
    </fieldset>
    <p role="status">{message}</p>
    {storageError && <p role="alert">{storageError}</p>}
    <History refresh={refresh} />
  </section>
}
