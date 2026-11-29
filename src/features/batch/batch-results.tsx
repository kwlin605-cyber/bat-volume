import { displayFileLabel, displayFileName } from '../../lib/file-name'
import { lazy, Suspense, type ReactNode, useEffect, useMemo, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import type { AnalysisEntry } from '../../services/analysis-state'
import { text } from '../../i18n/zh-TW'
import type { ReportFormat } from '../../reports/formats'
import type { BatchDisplaySettings, BatchSort } from '../../domain/batch-display'
import { buildBatchView, type BatchView } from './view-model'
import { ResultDialog } from './result-dialog'
import { useColumnLayout } from './use-column-layout'
import { RequirementPopover } from './requirement-popover'
import { useRowSelection } from './use-row-selection'
import type { MaterialSettings, WeightRange } from '../../domain/weight'
import type { WeightDisplayMode } from '../../domain/weight-unit'
import type { LengthDisplayMode } from '../../domain/length-unit'
import { useBatGrouping } from './use-bat-grouping'
import { BatchToolbar } from './batch-toolbar'
import { RemoveFileButton } from '../../components/remove-file-button'
import './batch.css'
import type { MassPropertyUnits } from '../../domain/mass-property-units'
const ReportPreviewDialog = lazy(() => import('./report-preview-dialog'))

export default function BatchResults({
  material,
  weightUnit,
  lengthUnit,
  onWeightUnitChange: selectMode,
  onLengthUnitChange: selectLengthUnit,
  onMaterialOpen,
  settingsLabel,
  modeSwitch, recordWorkspace, onRecordSelect,
  entries,
  requirements,
  display,
  onDisplayChange,
  sort,
  onSortChange,
  removing,
  onRemove,
  onRequirementChange,
  massUnits,
  onMassUnitsChange,
}: {
  massUnits: MassPropertyUnits
  onMassUnitsChange: (value: MassPropertyUnits) => void
  material: MaterialSettings
  weightUnit: WeightDisplayMode
  lengthUnit: LengthDisplayMode
  onWeightUnitChange: (value: WeightDisplayMode) => void
  onLengthUnitChange: (value: LengthDisplayMode) => void
  settingsLabel?: string
  modeSwitch?: ReactNode
  recordWorkspace?: ReactNode
  onRecordSelect?: (id: string) => void
  onMaterialOpen: () => void
  entries: AnalysisEntry[]
  requirements: Record<string, WeightRange>
  display: BatchDisplaySettings
  onDisplayChange: (value: BatchDisplaySettings) => void
  sort: BatchSort
  onSortChange: (value: BatchSort) => void
  removing: boolean
  onRemove: (id: string) => void
  onRequirementChange: (ids: readonly string[], range: WeightRange | null) => void
}) {
  const { visible, showMeasurementDistances } = display
  const { grouping, applyGrouping, storageUnavailable: groupingStorageUnavailable } = useBatGrouping()
  const [selected, setSelected] = useState<string | null>(null)
  const [report, setReport] = useState<{ format: ReportFormat; view: BatchView } | null>(null)
  const selectionKey = entries.map(entry => entry.id).join('|')
  useEffect(() => {
    setReport(null); setSelected(null)
  }, [selectionKey])
  useEffect(() => { if (removing) setSelected(null) }, [removing])
  const view = useMemo(() => buildBatchView(entries, visible, sort, { material, requirements, weightUnit }, lengthUnit, grouping, showMeasurementDistances, massUnits), [entries, visible, sort, material, requirements, weightUnit, lengthUnit, grouping, showMeasurementDistances, massUnits])
  const { areaRef, layout } = useColumnLayout(view, removing ? 48 : 0)
  const selection = useRowSelection(view.rows, removing, areaRef)
  const selectedEntry = entries.find(entry => entry.id === selected)
  function commitRequirement(range: WeightRange | null) {
    if (selection.editing) onRequirementChange(selection.editing.ids, range)
    selection.cancel()
  }
  const { summary } = view
  return <section className="batch-results" aria-labelledby="batch-title">
    <div className="batch-heading"><div><h1 id="batch-title">{text.resultsTitle}</h1><p className="batch-summary" aria-live="polite"><strong>{summary.total}</strong> {text.filesUnit}<span>·</span>{text.completedCount} {summary.calculated}{summary.failed > 0 && <><span>·</span><em>{text.failedCount} {summary.failed}</em></>}{summary.pending > 0 && <><span>·</span>{text.processingCount} {summary.pending}</>}</p></div>
      <BatchToolbar visible={visible} sort={sort} sortLabel={view.sortLabel} weightUnit={weightUnit} lengthUnit={lengthUnit} onLengthUnitChange={selectLengthUnit} pending={summary.pending > 0}
        massUnits={massUnits} onMassUnitsChange={next => { selection.cancel(); onMassUnitsChange(next) }} grouping={grouping} onGroupingChange={next => { selection.cancel(); applyGrouping(next) }}
        showMeasurementDistances={showMeasurementDistances} onMeasurementDistancesChange={show => { selection.cancel(); onDisplayChange({ ...display, showMeasurementDistances: show }) }}
        onVisibleChange={columns => { selection.cancel(); onDisplayChange({ ...display, visible: columns }) }} onSortChange={next => { selection.cancel(); onSortChange(next) }} onUnitChange={selectMode}
        settingsLabel={settingsLabel} onMaterialOpen={() => { selection.cancel(); onMaterialOpen() }} onExport={format => { selection.cancel(); setReport({ format, view }) }} />
    </div>

    {modeSwitch}
    {recordWorkspace}
    {groupingStorageUnavailable && <p className="report-error" role="alert">{text.storageUnavailable}</p>}
    <div className={`batch-table-area ${removing ? 'is-removing' : ''}`} ref={areaRef}><div className="batch-table-wrap" style={{ width: layout.width + 2 + (removing ? 48 : 0) }}>
      <table className={`batch-table ${selection.dragging ? 'is-selecting' : ''}`} style={{ width: layout.width + (removing ? 48 : 0) }}>
        <colgroup><col style={{ width: layout.filenameWidth }} />{layout.columns.map(({ column, width }) => <col key={column.id} style={{ width }} />)}{removing && <col style={{ width: 48 }} />}</colgroup>
        <thead><tr><th scope="col">{text.fileName}</th>{view.columns.map(column => <th scope="col" className={`numeric ${column.prominent ? 'metric-primary' : ''}`} key={column.id}>{column.label}<small>{column.unit}</small></th>)}{removing && <th className="remove-cell" scope="col"><span className="sr-only">{text.removeFiles}</span></th>}</tr></thead>
        <tbody>{view.rows.map(row => <tr key={row.id} data-row-id={row.id} className={selection.ids.includes(row.id) ? 'row-selected' : ''} tabIndex={row.pending || removing ? -1 : 0} aria-label={`${text.selectBat} ${displayFileLabel(row.name, row.sourceLabel)}`} aria-describedby="row-selection-help"
          onPointerDown={event => { if (!recordWorkspace) selection.pointerDown(event, row.id) }}
          onClick={event => { if (recordWorkspace && !removing && !row.pending) { onRecordSelect?.(row.id); return } if (!row.pending && !(event.target instanceof Element && event.target.closest('button:not(.requirement-trigger, .filename-button), input'))) selection.select(row.id, event, event.currentTarget) }}
          onKeyDown={event => { if (event.target === event.currentTarget && !row.pending && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); if (recordWorkspace) onRecordSelect?.(row.id); else selection.select(row.id, event, event.currentTarget) } }}>
          <td><div className="filename-line"><button type="button" className="filename-button" disabled={row.pending} aria-label={`${text.previewFile} ${displayFileLabel(row.name, row.sourceLabel)}`} onClick={event => { if (event.ctrlKey || event.shiftKey) return; event.stopPropagation(); selection.cancel(); setSelected(row.id) }}>{displayFileName(row.name)}</button>
            {row.sourceLabel && <span className="source-tag">{row.sourceLabel}</span>}</div>
            {row.pending && <span className="row-loading"><LoaderCircle size={12} className="spin" aria-hidden="true" />{text.loading}</span>}
            {row.status.detail && <span className="row-diagnostic">{row.status.detail}</span>}
          </td>
          {view.columns.map(column => <td className={`numeric ${column.prominent ? 'metric-primary' : ''} ${column.splitUnits && row.cells[column.id].secondary ? 'metric-dual-value' : ''}`} key={column.id}>
            {column.id === 'batWeight'
              ? <button type="button" className="requirement-trigger" disabled={row.pending || removing} aria-label={`${text.selectBat} ${displayFileLabel(row.name, row.sourceLabel)}`}><span>{row.cells[column.id].display}</span>{row.cells[column.id].secondary && <small className="weight-secondary">{row.cells[column.id].secondary}</small>}</button>
              : column.splitUnits && row.cells[column.id].secondary
                ? <div className="dual-unit-value"><span>{row.cells[column.id].display}</span><span>{row.cells[column.id].secondary}</span></div>
                : <>{row.cells[column.id].display}{row.cells[column.id].secondary && <small className="weight-secondary">{row.cells[column.id].secondary}</small>}{row.cells[column.id].caption && <small className="weight-caption">{row.cells[column.id].caption}</small>}{row.cells[column.id].measurement && <small className="measurement-caption">{row.cells[column.id].measurement}</small>}</>}
          </td>)}
          {removing && <td className="remove-cell"><RemoveFileButton name={row.name} sourceLabel={row.sourceLabel} onRemove={() => onRemove(row.id)} /></td>}
        </tr>)}</tbody>
      </table>
    </div>
      <p id="row-selection-help" className="sr-only">{text.selectionKeyboardHint}</p>
    </div>
    {!recordWorkspace && selection.editing && <RequirementPopover key={selection.editing.ids.join('|')} selection={selection.editing} hidden={selection.dragging}
      value={selection.editing.ids.length === 1 ? requirements[selection.editing.ids[0]] ?? null : null}
      onCommit={commitRequirement} onCancel={selection.cancel} />}
    {selectedEntry && <ResultDialog material={material} requirement={requirements[selectedEntry.id] ?? null} massUnits={massUnits} key={selectedEntry.id} entry={selectedEntry} onDismiss={() => setSelected(null)} />}
    {report && <Suspense fallback={<p role="status">{text.preparingReport}</p>}><ReportPreviewDialog view={report.view} format={report.format} onDismiss={() => setReport(null)} /></Suspense>}
  </section>
}
