import { type ReactNode, useState } from 'react'
import { Box, ChevronDown, CircleAlert, FileCode2, LoaderCircle, Settings2, X } from 'lucide-react'
import type { AnalysisEntry } from '../services/analysis-state'
import type { MaterialSettings, WeightRange } from '../domain/weight'
import { estimateBatWeight, calculateMaterialWeight } from '../domain/weight'
import { stages, supportsStageVolumes, type StageVolumes } from '../domain/weighing'
import type { WeightDisplayMode } from '../domain/weight-unit'
import type { LengthDisplayMode } from '../domain/length-unit'
import { materialWeightNotice } from '../lib/material-weight-notice'
import { weightDisplay, weightUnitLabel } from '../lib/weight-display'
import { lengthDisplay } from '../lib/length-display'
import { formatCoordinate, formatDimension, formatVolume } from '../lib/format'
import { displayFileName } from '../lib/file-name'
import { diagnosticText, gripDiagnosticText, text } from '../i18n/zh-TW'
import { MobileWeightControls, RecordDialogButton } from './mobile-weight-controls'
import type { CalculationMode } from '../hooks/use-weighing-preferences'
import { MobilePreviewDialog } from './mobile-preview-dialog'
import { calculateBatProperties } from '../domain/bat-properties'
import { BatPropertiesSummary } from './bat-properties-summary'
import type { MassPropertyUnits } from '../domain/mass-property-units'
import { defaultMassPropertyUnits } from '../config/mass-properties'

interface Props {
  stageVolumes?: StageVolumes | null
  showTrimmed?: boolean
  calculationMode?: CalculationMode
  onCalculationModeChange?: (value: CalculationMode) => void
  hasWood?: boolean
  trialOz?: string
  onTrialOzChange?: (value: string) => void
  recordPanel?: ReactNode
  massUnits?: MassPropertyUnits
  entry: AnalysisEntry
  material: MaterialSettings
  weightUnit: WeightDisplayMode
  lengthUnit: LengthDisplayMode
  requirement?: WeightRange | null
  onWeightUnitChange?: (unit: WeightDisplayMode) => void
  onLengthUnitChange?: (unit: LengthDisplayMode) => void
  onRequirementChange?: (range: WeightRange | null) => void
  onMaterialOpen: () => void
  onOpenLibrary: () => void
  onClose?: () => void
}

export function MobileResultView({
  entry, recordPanel, stageVolumes, showTrimmed = false, calculationMode = 'target', onCalculationModeChange, hasWood = true, trialOz = '', onTrialOzChange,
  material,
  weightUnit,
  lengthUnit,
  requirement = null,
  onRequirementChange,
  onMaterialOpen,
  onOpenLibrary,
  onClose,
  massUnits = defaultMassPropertyUnits,
}: Props) {
  const [show3d, setShow3d] = useState(false)
  const state = entry.state
  const source = entry.source
  const result = state.status === 'result' ? state.result : null
  const calculated = result?.status === 'calculated'
  const stockMode = calculationMode === 'stock'
  const target = stockMode ? null : requirement
  const activeMaterial = stockMode ? { ...material, referenceDensity: null } : { ...material, weightG: null }
  const materialCalc = calculated && result
    ? calculateMaterialWeight(activeMaterial, result.volumeCm3, target, result.dimensions)
    : null
  const notice = materialWeightNotice(materialCalc, Boolean(target))
  const usableMaterial = stockMode && materialCalc?.kind !== 'reference' ? { ...activeMaterial, weightG: null } : activeMaterial
  const properties = calculateBatProperties(result, usableMaterial, target)
  const canTrial = result && supportsStageVolumes(result)
  const stageMaterial = calculated ? usableMaterial : activeMaterial
  const stageResults = stockMode && stages.filter(stage => stage === 'whole' || showTrimmed).map(stage => {
    const grams = estimateBatWeight(stageMaterial, stageVolumes?.[stage] ?? null)
    return <div className="mobile-weight-block" key={stage}>
      <span className="mobile-weight-label">{text.stageEstimate[stage]}</span>
      <div className="mobile-weight-val-wrap"><span className="mobile-weight-val">{grams === null ? text.missingValue : weightDisplay(grams, undefined, 'g').display}</span>
        {grams !== null && <small className="mobile-weight-sub">{text.weightUnit}</small>}</div>
    </div>
  })
  const recordButton = recordPanel && <RecordDialogButton model={displayFileName(source.name)}>{recordPanel}</RecordDialogButton>
  const batWeightFormatted = properties.weightG
    ? weightDisplay(properties.weightG.min, properties.weightG.max, 'g')
    : null

  // Required material weight display
  const matWeightFormatted = materialCalc && materialCalc.kind === 'recommended'
    ? weightDisplay(materialCalc.range.min, materialCalc.range.max, weightUnit)
    : materialCalc && materialCalc.kind === 'reference'
      ? weightDisplay(materialCalc.weightG, undefined, weightUnit)
      : null

  const dimensions = calculated && result ? result.dimensions : null
  const grip = dimensions?.grip
  const lengthFormatted = dimensions ? lengthDisplay(dimensions.lengthMm, lengthUnit) : null

  const maxDia = dimensions?.maximumDiameterMm ?? null
  const gripDia = grip?.status === 'detected' ? grip.diameterMm : null

  return (
    <div className="mobile-view-container">
      {/* Top Header Bar: Entire dark row is clickable to switch model */}
      <header className="mobile-header-bar">
        <button
          type="button"
          className="mobile-header-file-btn"
          onClick={onOpenLibrary}
          aria-label={`${text.switchBat}: ${displayFileName(source.name)}`}
          title={`${text.switchBat}: ${displayFileName(source.name)}`}
        >
          <FileCode2 size={16} className="mobile-header-icon" aria-hidden="true" />
          <span className="mobile-header-name" title={displayFileName(source.name)}>
            {displayFileName(source.name)}
          </span>
          <ChevronDown size={14} className="mobile-header-chevron" aria-hidden="true" />
        </button>
        <div className="mobile-header-actions">
          <button
            type="button"
            className="mobile-header-btn"
            onClick={onMaterialOpen}
            aria-label={text.settings}
            title={text.settings}
          >
            <Settings2 size={15} aria-hidden="true" />
          </button>
          {onClose && (
            <button
              type="button"
              className="mobile-header-btn"
              onClick={onClose}
              aria-label={text.closeBat}
              title={text.closeBat}
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="mobile-view-content">
        {canTrial ? (
          <section className="mobile-card mobile-weight-hero" aria-label={text.weightMode}>
            <MobileWeightControls recordButton={recordButton} stockResults={stageResults} mode={calculationMode} changeMode={onCalculationModeChange}
              trialOz={trialOz} changeTrial={onTrialOzChange} hasWood={hasWood} openWood={onMaterialOpen}
              requirement={requirement} changeRequirement={onRequirementChange} />

            {/* Weight Grid */}
            {calculated && !stockMode && <div className="mobile-weights-grid">
              {/* Left: Bat Weight (Target or Estimated) */}
              <div className="mobile-weight-block">
                <span className="mobile-weight-label">
                  {target ? text.batWeight : text.estimatedBatWeight}
                </span>
                <div className="mobile-weight-val-wrap">
                  {batWeightFormatted ? (
                    <>
                      <span className="mobile-weight-val">{batWeightFormatted.display}</span>
                      <small className="mobile-weight-sub">{text.weightUnit}</small>
                    </>
                  ) : (
                    <span className="mobile-weight-val text-[color:var(--ui-controlHint)]">{text.missingValue}</span>
                  )}
                </div>
              </div>

              <div className="mobile-weight-block">
                <span className="mobile-weight-label">{text.requiredMaterialWeight}</span>
                <div className="mobile-weight-val-wrap">
                  {matWeightFormatted ? (
                    <>
                      <span className="mobile-weight-val font-semibold">{matWeightFormatted.display}</span>
                      <small className="mobile-weight-sub">
                        {weightUnit === 'both' ? text.ounceUnit : weightUnitLabel(weightUnit)}
                      </small>
                    </>
                  ) : notice ? (
                    <span className="mobile-weight-val text-[color:var(--ui-warningText)] text-sm">{notice}</span>
                  ) : (
                    <span className="mobile-weight-val text-[color:var(--ui-controlHint)]">{text.missingValue}</span>
                  )}
                  {matWeightFormatted?.secondary && (
                    <small className="mobile-weight-sub">/ {matWeightFormatted.secondary} {text.weightUnit}</small>
                  )}
                </div>
              </div>
            </div>}
            {stockMode && notice && <p className="weight-input-error" role="status">{notice}</p>}
          </section>
        ) : recordButton}
        {state.status === 'loading' ? (
          <div className="mobile-card mobile-loading-card">
            <LoaderCircle className="spin text-[color:var(--ui-controlMuted)]" size={26} aria-hidden="true" />
            <p className="mobile-loading-text">{text.loadingDescription}</p>
          </div>
        ) : calculated && result && dimensions ? (
          <>
            {/* Geometry Dimensions Card */}
            <section className="mobile-card mobile-dimensions-card">
              <dl className="mobile-dims-list">
                {/* Length */}
                <div className="mobile-dim-row">
                  <dt>{text.retainedLength}</dt>
                  <dd>
                    {lengthFormatted ? (
                      <>
                        {lengthFormatted.secondary && (
                          <small className="text-[color:var(--ui-controlMuted)] font-normal text-xs">{lengthFormatted.secondary}</small>
                        )}
                        <span>{lengthFormatted.display}</span>
                        <span className="mobile-dim-unit">
                          {lengthUnit === 'in' ? text.inchUnit : text.centimetreUnit}
                        </span>
                      </>
                    ) : (
                      <span className="text-[color:var(--ui-controlHint)]">{text.missingValue}</span>
                    )}
                  </dd>
                </div>

                {/* Maximum Diameter */}
                <div className="mobile-dim-row">
                  <dt>{text.maximumDiameter}</dt>
                  <dd>
                    {maxDia !== null ? (
                      <>
                        <span>{formatDimension(maxDia)}</span>
                        <span className="mobile-dim-unit">{text.millimetreUnit}</span>
                      </>
                    ) : (
                      <span className="text-[color:var(--ui-controlHint)]">{text.missingValue}</span>
                    )}
                  </dd>
                </div>

                {/* Grip Diameter */}
                <div className="mobile-dim-row">
                  <dt>{text.minimumGripDiameter}</dt>
                  <dd>
                    {gripDia !== null ? (
                      <>
                        <span>{formatDimension(gripDia)}</span>
                        <span className="mobile-dim-unit">{text.millimetreUnit}</span>
                      </>
                    ) : (
                      <span className="text-[color:var(--ui-controlHint)]">
                        {grip && grip.status === 'undetermined' ? gripDiagnosticText[grip.code] : text.missingValue}
                      </span>
                    )}
                  </dd>
                </div>

                {/* Retained Volume */}
                <div className="mobile-dim-row">
                  <dt>{text.retainedVolume}</dt>
                  <dd>
                    <span>{formatVolume(result.volumeCm3)}</span>
                    <span className="mobile-dim-unit">{text.volumeUnit}</span>
                  </dd>
                </div>
              </dl>

              <BatPropertiesSummary properties={properties} units={massUnits} showWeight={false} className="mobile-property-list" />

              {/* Collapsible Cuts */}
              <details className="mobile-cut-details">
                <summary>{text.cuts}</summary>
                <div className="mobile-cut-values">
                  <div className="mobile-cut-item">
                    <span>{text.cutLow}</span>
                    <strong>{formatCoordinate(result.cuts.low)} {text.millimetreUnit}</strong>
                  </div>
                  <div className="mobile-cut-item">
                    <span>{text.cutHigh}</span>
                    <strong>{formatCoordinate(result.cuts.high)} {text.millimetreUnit}</strong>
                  </div>
                </div>
              </details>
            </section>

            {/* 3D Action Button: Positioned cleanly right below the dimensions table */}
            {calculated && result?.profile && (
              <button
                type="button"
                className="mobile-3d-action-button"
                onClick={() => setShow3d(true)}
              >
                <Box size={16} aria-hidden="true" />
                <span>{text.view3dPreviewButton}</span>
              </button>
            )}
          </>
        ) : state.status === 'unavailable' ? (
          <div className="mobile-card mobile-error-card" role="status">
            <CircleAlert size={28} className="text-[color:var(--ui-controlMuted)]" aria-hidden="true" />
            <h2>{text[state.reason]}</h2>
          </div>
        ) : result?.status === 'undetermined' ? (
          <div className="mobile-card mobile-error-card">
            <CircleAlert size={28} className="text-[color:var(--ui-controlMuted)]" aria-hidden="true" />
            <h2>{diagnosticText[result.code]}</h2>
            <p>{text.failureDescription}</p>
          </div>
        ) : null}
      </main>

      {/* 3D Fullscreen Modal */}
      {show3d && calculated && result?.profile && (
        <MobilePreviewDialog entryId={entry.id} properties={properties} massUnits={massUnits} result={result} onClose={() => setShow3d(false)} />
      )}
    </div>
  )
}
