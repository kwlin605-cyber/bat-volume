import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { StockPosition } from '../../domain/weighing'
import type { MaterialProfile } from '../../domain/material-profile'
import { text } from '../../i18n/zh-TW'
import { formatCoordinate, formatCorrectionPercent } from '../../lib/format'
import { BladeWidthSettings } from './blade-width-settings'
import { NumberField } from './material-number-field'
import { MaterialSelector } from './material-selector'
import { MaterialSettingsForm } from './material-settings-form'
import { SettingsDialog } from './settings-dialog'

interface Props {
  selected: MaterialProfile | null
  profiles: readonly MaterialProfile[]
  onDelete?: (profile: MaterialProfile) => Promise<string | undefined>
  onSelect: (id: string) => void
  onApply: (profile: MaterialProfile, original: MaterialProfile | null) => string | void
  onDismiss: () => void
  bladeWidthMm: number
  onBladeWidthChange: (width: number) => boolean | void
  unitPreferences?: ReactNode
  position?: StockPosition
  onPosition?: (value: StockPosition) => boolean | void
  trialDensity: number | null
  trialInput: string
  onTrialInput: (value: string) => void
  onMachineSaved?: () => void
  syncControls?: ReactNode
  storageUnavailable?: boolean
}

export function MaterialDialog({ selected, profiles, onDelete, onSelect, onApply, onDismiss, bladeWidthMm,
  onBladeWidthChange, unitPreferences, position, onPosition, onMachineSaved, trialDensity, trialInput, onTrialInput, syncControls, storageUnavailable }: Props) {
  const mobile = Boolean(unitPreferences)
  const [expanded, setExpanded] = useState(false)
  const [editor, setEditor] = useState<{ profile: MaterialProfile | null } | null>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const toggle = useRef<HTMLButtonElement | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const workspace = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (editor) heading.current?.focus()
    else if (opener.current) {
      const target = opener.current.getClientRects().length ? opener.current :
        toggle.current ?? workspace.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"], button')
      target?.focus()
      opener.current = null
    }
  }, [editor])
  const showDetail = !mobile || !expanded
  return (
    <SettingsDialog title={mobile ? text.settings : text.materialSettings} onDismiss={onDismiss}
      secondaryPage={unitPreferences ? { primaryLabel: text.materialSettings, label: text.displayUnits, content: unitPreferences } : undefined}>
      <div className="wood-workspace" ref={workspace}>
        <div hidden={mobile && !!editor}>
          <MaterialSelector canEdit={!!onDelete} profiles={profiles} selected={selected} mobile={mobile} expanded={expanded}
            disabled={!!editor} toggleRef={toggle} onToggle={() => setExpanded(!expanded)}
            onSelect={id => { onSelect(id); setExpanded(false); toggle.current?.focus() }}
            onEdit={(profile, button) => { opener.current = button; setEditor({ profile }) }} />
        </div>
        <div className="wood-detail" hidden={!editor && !showDetail}>
          {editor ? <>
            <h3 ref={heading} tabIndex={-1}>{editor.profile ? text.editNamedMaterial(editor.profile.name) : text.newMaterial}</h3>
            {selected && <p className="wood-current">{text.currentMaterialName(selected.name)}</p>}
            <MaterialSettingsForm onDelete={onDelete} profile={editor.profile} profiles={profiles} onDismiss={() => setEditor(null)}
              onApply={profile => {
                const error = onApply(profile, editor.profile)
                if (error) return error
                setExpanded(mobile && !!editor.profile)
                setEditor(null)
              }} />
          </> : <>
            {selected && <>
              {!mobile && <h3>{text.currentMaterialName(selected.name)}</h3>}
              <dl className="wood-dimensions">
                <div><dt>{text.stockDiameter}</dt><dd>{selected.diameterCm} {text.centimetreUnit}</dd></div>
                <div><dt>{text.stockLength}</dt><dd>{selected.lengthCm} {text.centimetreUnit}</dd></div>
                <div><dt>{text.measuredWeightError}</dt><dd>{formatCorrectionPercent(selected.weightErrorPercent)}{text.percentUnit}</dd></div>
                <div><dt>{text.wholeAllowance}</dt><dd>{selected.wholeAllowanceMm ?? 0} {text.millimetreUnit}</dd></div>
                <div><dt>{text.trimmedAllowance}</dt><dd>{selected.trimmedAllowanceMm ?? 0} {text.millimetreUnit}</dd></div>
                <div><dt>{text.selectionInset}</dt><dd>{selected.insetPercent ?? 3}%</dd></div>
              </dl>
              {!mobile && <>
                <NumberField label={text.trialMaterialWeight} unit={text.weightUnit} value={trialInput} change={onTrialInput} optional />
                {trialDensity !== null && <p className="effective-density">{text.densityInUse} {formatCoordinate(trialDensity)} {text.densityUnit}</p>}
                {trialInput && trialDensity === null && <p role="alert" className="weight-input-error">{text.invalidPositiveNumber}</p>}
              </>}
            </>}
            <BladeWidthSettings onSaved={onMachineSaved} position={position} onPosition={onPosition} width={bladeWidthMm} onApply={onBladeWidthChange} />
          </>}
        </div>
      </div>
      {!editor && syncControls}
      {storageUnavailable && <p className="weight-input-error" role="alert">{text.storageUnavailable}</p>}
    </SettingsDialog>
  )
}
