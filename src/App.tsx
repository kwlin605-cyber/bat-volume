import { useCallback, useEffect, useRef, useState } from 'react'
import { FileUp, FolderArchive, LoaderCircle, Plus, Settings2, ShieldCheck } from 'lucide-react'
import { Button } from './components/ui/button'
import BatchResults from './features/batch/batch-results'
import { useBatchSession } from './hooks/use-batch-session'
import { FileActions } from './components/file-actions'
import { PreviewStockContext } from './hooks/use-whole-stock-preview'
import { useStageVolumes } from './hooks/use-stage-volumes'
import { useBladeWidth } from './hooks/use-blade-width'
import { useDesktop } from './hooks/use-desktop'
import { supportsStageVolumes } from './domain/weighing'
import { materialDensity } from './domain/weight'
import { useMaterialSettings } from './features/batch/use-material-settings'
import { MaterialSyncReview } from './components/material-sync-review'
import { SaveToast } from './components/save-toast'
import { googleSheet } from './config/google-sheet'
import { useWeightUnit } from './features/batch/use-weight-unit'
import { useLengthUnit } from './features/batch/use-length-unit'
import { WeighingWorkspace } from './features/batch/weighing-panel'
import { useWeighingSync } from './hooks/use-weighing-sync'
import { useWeighingPreferences } from './hooks/use-weighing-preferences'
import type { AnalysisEntry } from './services/analysis-state'
import { MaterialDialog } from './features/batch/material-dialog'
import { DisplayUnitSettings } from './features/batch/display-unit-settings'
import { PresetLibraryDialog } from './components/preset-library-dialog'
import { MobilePresetDrawer } from './components/mobile-preset-drawer'
import { MobileResultView } from './components/mobile-result-view'
import { GoogleSheetDialog } from './components/google-sheet-dialog'
import { text } from './i18n/zh-TW'
import { useMassPropertyUnits } from './hooks/use-mass-property-units'

export default function App() {
  const input = useRef<HTMLInputElement>(null)
  const blade = useBladeWidth()
  const {
    entries, loadFile,
    requirements,
    display,
    sort,
    restoring,
    storageUnavailable,
    addFiles,
    addPreset,
    removeFile,
    clearFiles,
    setFileRequirements,
    updateDisplay,
    updateSort,
  } = useBatchSession(blade.widthMm)

  const desktop = useDesktop()
  const massUnits = useMassPropertyUnits()

  const [session, setSession] = useState<{ token: string; expires: number } | null>(null)
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null)
  const notify = useCallback((message: string) => setToast(old => ({ id: (old?.id ?? 0) + 1, message })), [])
  const dismissToast = useCallback(() => setToast(null), [])
  const expire = useCallback(() => setSession(null), [])
  useEffect(() => {
    if (!session) return
    const timer = window.setTimeout(expire, Math.max(0, session.expires - Date.now()))
    return () => window.clearTimeout(timer)
  }, [session, expire])
  const delivery = useWeighingSync(session?.token, notify, expire)
  const weighing = useWeighingPreferences()
  const { processing, showRecords, showTrimmed, position } = weighing.value
  const woods = useMaterialSettings(session?.token, notify, expire, processing.insetPercent)
  const { material, profiles, selected, selectProfile, applyProfile, storageUnavailable: materialStorageUnavailable } = woods
  const { mode: weightUnit, selectMode: selectWeightUnit, storageUnavailable: weightUnitStorageUnavailable } = useWeightUnit()
  const { mode: lengthUnit, selectMode: selectLengthUnit, storageUnavailable: lengthUnitStorageUnavailable } = useLengthUnit()

  const [dragging, setDragging] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const login = () => setSheetOpen(true)
  const syncControls = <div className="wood-sync-controls">
    <span role="status">{session && woods.status === 'ready' ? text.sheetConnected(googleSheet.expectedName) : text.syncLabels[woods.status]}</span>
    {woods.errorText && <span className="weight-input-error">{woods.errorText}</span>}
    <div className="material-actions">
      {!session && <Button variant="outline" onClick={login}>{text.syncLogin}</Button>}
      {woods.status !== 'checking' && woods.status !== 'ready' &&
        <Button variant="outline" onClick={woods.retry}>{woods.status === 'choose' ? text.syncReview : text.syncRetry}</Button>}
    </div>
  </div>
  const settingsLabel = selected ? text.materialSettingsWithName(selected.name) : text.materialSettings

  const hasFile = entries.length > 0
  const activeEntry = entries.at(-1) ?? null
  const stageTrial = !desktop && weighing.value.mode === 'stock' && activeEntry?.state.status === 'result' && supportsStageVolumes(activeEntry.state.result)
  const trialVolumes = useStageVolumes(stageTrial ? activeEntry.id : undefined, selected, blade.widthMm, position, processing, loadFile)
  function recordPanel(entry: AnalysisEntry | null) {
    if (!entry || !showRecords) return null
    if (entry.state.status !== 'result') return <p role="status">{entry.state.status === 'loading' ? text.loading : text[entry.state.reason]}</p>
    if (!supportsStageVolumes(entry.state.result)) {
      return <p role="status">{text.noStageVolume}</p>
    }
    const base = selected && woods.bases[selected.id]
    return <WeighingWorkspace key={entry.id} profiles={profiles} selected={selected} selectWood={() => setSettingsOpen(true)} entry={entry} width={blade.widthMm}
      token={session?.token} materialId={session ? base?.profile.id : selected?.id} processing={processing} showTrimmed={showTrimmed} trialVolumes={stageTrial ? trialVolumes : undefined}
      feedback={delivery.feedback} retry={delivery.retry} expire={expire} position={weighing.value.position} loadFile={loadFile} />
  }

  const acceptFiles = (files: File[]) => {
    if (!files.length) return
    setRemoving(false)
    if (desktop) {
      addFiles(files)
    } else {
      // Mobile mode: single-item replacement. Clear existing and add the single new file.
      clearFiles()
      addFiles(files.slice(0, 1))
    }
  }

  const remove = (id: string) => {
    if (entries.length === 1) setRemoving(false)
    removeFile(id)
  }

  const clear = () => {
    setRemoving(false)
    clearFiles()
  }

  const choose = () => input.current?.click()

  return (
    <div
      className="app-shell"
      onDragOver={event => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={event => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
          setDragging(false)
        }
      }}
      onDrop={event => {
        event.preventDefault()
        setDragging(false)
        acceptFiles(Array.from(event.dataTransfer.files))
      }}
    >
      <input
        ref={input}
        hidden
        type="file"
        accept=".anc"
        multiple={desktop}
        aria-label={text.upload}
        onChange={event => {
          const files = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ''
          acceptFiles(files)
        }}
      />

      <PreviewStockContext.Provider value={{ wood: selected, width: blade.widthMm, position, processing, loadFile }}>
      <main className={`app-main ${hasFile ? 'with-result' : 'is-empty'} ${removing ? 'is-removing' : ''}`}>
        {restoring ? (
          <p className="session-restoring" role="status">
            <LoaderCircle className="spin" size={18} aria-hidden="true" />
            {text.restoringFiles}
          </p>
        ) : !hasFile ? (
          <section className="empty-state">
            <div className="upload-symbol">
              <FileUp size={27} strokeWidth={1.5} aria-hidden="true" />
            </div>
            <h1>{text.emptyTitle}</h1>
            <p>{desktop ? text.desktopEmptyDescription : text.emptyDescription}</p>
            <Button className="material-entry" variant="outline" onClick={() => setSettingsOpen(true)}>
              <Settings2 aria-hidden="true" />{settingsLabel}
            </Button>
            <div className="empty-state-actions">
              <Button onClick={() => setLibraryOpen(true)}>
                <FolderArchive aria-hidden="true" size={16} />
                {text.browseLibrary}
              </Button>
              <Button variant="outline" onClick={choose}>
                <Plus aria-hidden="true" size={16} />
                {text.uploadFromDevice}
              </Button>
            </div>
          </section>
        ) : desktop ? (
          <BatchResults
            massUnits={massUnits.units}
            onMassUnitsChange={massUnits.applyUnits}
            material={material}
            weightUnit={weightUnit}
            lengthUnit={lengthUnit}
            onWeightUnitChange={selectWeightUnit}
            onLengthUnitChange={selectLengthUnit}
            onMaterialOpen={() => setSettingsOpen(true)}
            settingsLabel={settingsLabel}
            entries={entries}
            requirements={requirements}
            display={display}
            onDisplayChange={updateDisplay}
            sort={sort}
            onSortChange={updateSort}
            removing={removing}
            onRemove={remove}
            onRequirementChange={setFileRequirements}
          />
        ) : activeEntry ? (
          <MobileResultView
            massUnits={massUnits.units}
            key={activeEntry.id}
            recordPanel={recordPanel(activeEntry)}
            calculationMode={weighing.value.mode}
            onCalculationModeChange={mode => weighing.change({ mode })}
            trialOz={woods.trialOz}
            onTrialOzChange={woods.setTrialInput}
            showTrimmed={showTrimmed} stageVolumes={trialVolumes}
            hasWood={!!selected}
            entry={activeEntry}
            material={material}
            weightUnit={weightUnit}
            lengthUnit={lengthUnit}
            requirement={requirements[activeEntry.id] ?? null}
            onWeightUnitChange={selectWeightUnit}
            onLengthUnitChange={selectLengthUnit}
            onRequirementChange={range => setFileRequirements([activeEntry.id], range)}
            onMaterialOpen={() => setSettingsOpen(true)}
            onOpenLibrary={() => setLibraryOpen(true)}
            onClose={() => remove(activeEntry.id)}
          />
        ) : null}
      </main>
      </PreviewStockContext.Provider>

      {session && delivery.storageError && <p className="session-storage-error" role="alert">
        {text.localWriteFailed} <button type="button" onClick={delivery.retry}>{text.syncRetry}</button>
      </p>}
      {storageUnavailable && <p className="session-storage-error" role="alert">{text.sessionStorageUnavailable}</p>}
      {blade.storageUnavailable && <p className="session-storage-error" role="alert">{text.storageUnavailable}</p>}
      {(weighing.unavailable || materialStorageUnavailable || weightUnitStorageUnavailable || lengthUnitStorageUnavailable || massUnits.storageUnavailable) && <p className="session-storage-error" role="alert">{text.storageUnavailable}</p>}

      {/* Floating Action Buttons: Desktop gets batch FileActions */}
      {hasFile && desktop && (
        <FileActions
          removing={removing}
          onAdd={choose}
          onOpenLibrary={() => setLibraryOpen(true)}
          onToggleRemoving={() => setRemoving(value => !value)}
          onClear={clear}
        />
      )}

      {/* Preset Library: Desktop Modal (Toggle mode, remains open) vs Mobile Bottom Drawer (Single-pick replace) */}
      {libraryOpen && (
        desktop ? (
          <PresetLibraryDialog
            currentPresetIds={new Set(entries.flatMap(entry => entry.origin?.kind === 'preset' ? [entry.origin.id] : []))}
            onSelect={preset => {
              setRemoving(false)
              addPreset(preset)
            }}
            onRemovePreset={id => {
              const target = entries.find(entry => entry.origin?.kind === 'preset' && entry.origin.id === id)
              if (target) remove(target.id)
            }}
            onDismiss={() => setLibraryOpen(false)}
          />
        ) : (
          <MobilePresetDrawer
            currentPresetIds={new Set(entries.flatMap(entry => entry.origin?.kind === 'preset' ? [entry.origin.id] : []))}
            onSelect={preset => {
              setRemoving(false)
              clearFiles()
              addPreset(preset)
              setLibraryOpen(false)
            }}
            onDismiss={() => setLibraryOpen(false)}
          />
        )
      )}

      {settingsOpen && (
        <MaterialDialog key={session ? "owner" : "guest"} onDelete={session ? woods.deleteProfile : undefined}
          selected={selected}
          profiles={profiles}
          syncControls={syncControls}
          onMachineSaved={() => notify(text.toastSaved)}
          onSelect={selectProfile}
          position={weighing.value.position}
          processing={processing}
          showTrimmed={desktop || showTrimmed}
          onPosition={(position, processing) => weighing.change({ position, processing })}
          storageUnavailable={materialStorageUnavailable || blade.storageUnavailable || weighing.unavailable}
          bladeWidthMm={blade.widthMm}
          onBladeWidthChange={blade.applyBladeWidth}
          trialDensity={material.weightG === null ? null : materialDensity(material)}
          trialInput={woods.trialOz}
          onTrialInput={woods.setTrialInput}
          onApply={applyProfile}
          onDismiss={() => setSettingsOpen(false)}
          unitPreferences={!desktop ? (<>
            <div className="weigh-display-options">
              <label><input type="checkbox" checked={showRecords} onChange={e => weighing.change({ showRecords: e.target.checked })} />{text.showRecords}</label>
              <label><input type="checkbox" checked={showTrimmed} onChange={e => weighing.change({ showTrimmed: e.target.checked })} />{text.showTrimmed}</label>
            </div>
            <DisplayUnitSettings
              weightUnit={weightUnit}
              lengthUnit={lengthUnit}
              onWeightUnitChange={selectWeightUnit}
              onLengthUnitChange={selectLengthUnit}
              massUnits={massUnits.units}
              onMassUnitsChange={massUnits.applyUnits}
            />
          </>) : undefined}
        />
      )}

      {sheetOpen && <GoogleSheetDialog onDismiss={() => setSheetOpen(false)} onConnected={verified => {
        setSession(verified)
        setSheetOpen(false)
      }} />}
      {session && woods.review && woods.differences.length > 0 && <MaterialSyncReview items={woods.differences}
        empty={woods.emptyCloud} busy={woods.status === 'checking'} dismiss={woods.dismiss} decide={woods.decide} />}
      {toast && <SaveToast key={toast.id} message={toast.message} dismiss={dismissToast} />}

      <footer className="app-footer">
        <ShieldCheck size={13} aria-hidden="true" />
        <span>{text.privacy}</span>
      </footer>

      {dragging && (
        <div className="drop-overlay">
          <FileUp size={32} aria-hidden="true" />
          <span>{text.drop}</span>
        </div>
      )}
    </div>
  )
}
