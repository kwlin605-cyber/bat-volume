import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MaterialDialog } from '../src/features/batch/material-dialog'
import { MaterialSettingsForm } from '../src/features/batch/material-settings-form'
import { DisplayUnitSettings } from '../src/features/batch/display-unit-settings'
import { text } from '../src/i18n/zh-TW'

const empty = { async onDelete() { return undefined }, selected: null, profiles: [], bladeWidthMm: 5, onBladeWidthChange() {}, onApply() {}, onDismiss() {}, onSelect() {}, trialDensity: null, trialInput: '', onTrialInput() {} }
const profile = { id: 'wood', name: '楓木', lengthCm: 90, diameterCm: 7, referenceDensity: null, weightG: null, weightErrorPercent: 0 }
const mobileMarkup = () => renderToStaticMarkup(createElement(MaterialDialog, {
  ...empty, selected: profile, profiles: [profile],
  unitPreferences: createElement(DisplayUnitSettings, {
    weightUnit: 'g', lengthUnit: 'cm', massUnits: { balance: 'in', inertia: 'oz-in2' },
    onWeightUnitChange() {}, onLengthUnitChange() {}, onMassUnitsChange() {},
  }),
}))

describe('settings dialog focus', () => {
  it('gives initial focus to the heading instead of a number input', () => {
    const markup = renderToStaticMarkup(createElement(MaterialDialog, empty))
    const heading = markup.match(/<h2\b[^>]*>/)?.[0]
    expect(heading).toContain('tabindex="-1"')
    expect(heading).toContain('autofocus=""')
    expect(markup).not.toMatch(/<input\b[^>]*autofocus/)
  })

  it.each([[2.345678, '2.35'], [-99.9999, '-99.9999']])('opens a readable, valid error field for %s percent', (percent, expected) => {
    const profile = { id: 'wood', name: '木料', lengthCm: 90, diameterCm: 7, referenceDensity: null, weightG: null, weightErrorPercent: percent }
    const markup = renderToStaticMarkup(createElement(MaterialSettingsForm, { profile, profiles: [profile], onApply() {}, onDismiss() {} }))
    const field = markup.match(/<input[^>]*aria-label="估算重量誤差"[^>]*>/)?.[0]
    expect(field).toContain(`value="${expected}"`)
  })

  it('uses the same non-input initial focus for mobile settings', () => {
    const markup = mobileMarkup()
    expect(markup).toMatch(/<h2\b[^>]*tabindex="-1"[^>]*autofocus=""[^>]*>設定<\/h2>/)
    expect(markup).not.toMatch(/<input\b[^>]*autofocus/)
  })
})

describe('mobile settings presentation', () => {
  it('offers the first wood and shared blade settings even without an active wood', () => {
    const markup = renderToStaticMarkup(createElement(MaterialDialog, empty))
    expect(markup).toContain(text.materialSettings)
    expect(markup).toContain(text.firstMaterial)
    expect(markup).toContain(text.bladeWidth)
    expect(markup).not.toContain('role="tab"')
    expect(markup).not.toContain('unit-selector')
  })

  it('shows desktop selection and independent edit actions, and starts the mobile list collapsed', () => {
    const markup = renderToStaticMarkup(createElement(MaterialDialog, { ...empty, selected: profile, profiles: [profile] }))
    expect(markup).toContain(text.materialSize(7, 90))
    expect(markup).toContain(text.editNamedMaterial(profile.name))
    expect(markup).toContain('aria-pressed="true"')
    expect(markup).not.toContain('aria-expanded="false"')
    const mobile = mobileMarkup()
    const listId = mobile.match(/aria-expanded="false" aria-controls="([^"]+)"/)![1]
    expect(mobile).toContain(`id="${listId}" hidden=""`)
  })

  it.each([false, true])('lets visitors select a wood without editing it, mobile=%s', mobile => {
    const markup = renderToStaticMarkup(createElement(MaterialDialog, {
      ...empty, onDelete: undefined, profiles: [profile], selected: profile, unitPreferences: mobile ? 'units' : undefined,
    }))
    expect(markup).toContain(text.materialSize(7, 90))
    expect(markup).not.toContain(text.editNamedMaterial(profile.name))
    expect(markup).not.toContain(text.newMaterial)
  })

  it.each([false, true])('shows the shared trimmed allowance only when enabled (%s)', showTrimmed => {
    const markup = renderToStaticMarkup(createElement(MaterialDialog, { ...empty, onPosition() {}, showTrimmed }))
    expect(markup.includes(text.trimmedAllowance)).toBe(showTrimmed)
    expect(markup).toContain(text.wholeAllowance)
    expect(markup).toContain(text.selectionInset)
  })

  it('opens on the material tab with correctly connected tab panels', () => {
    const markup = mobileMarkup()
    const tabs = [...markup.matchAll(/<button\b[^>]*role="tab"[^>]*>([^<]+)<\/button>/g)]
    expect(tabs.map(match => match[1])).toEqual([text.materialSettings, text.mobileDisplaySettings])
    expect(tabs[0][0]).toContain('aria-selected="true"')
    expect(tabs[0][0]).toContain('tabindex="0"')
    expect(tabs[1][0]).toContain('aria-selected="false"')
    expect(tabs[1][0]).toContain('tabindex="-1"')
    for (const tab of tabs) {
      const tabId = tab[0].match(/id="([^"]+)"/)![1]
      const panelId = tab[0].match(/aria-controls="([^"]+)"/)![1]
      expect(markup).toContain(`id="${panelId}" aria-labelledby="${tabId}"`)
    }
    expect(markup).toMatch(/<section\b[^>]*-secondary-panel[^>]*hidden=""/)
  })

  it('keeps units outside the material form and renders the current unit choices', () => {
    const markup = mobileMarkup()
    const form = renderToStaticMarkup(createElement(MaterialSettingsForm, { profile, profiles: [profile], onApply() {}, onDismiss() {} }))
    expect(form).toContain(text.stockDiameter)
    expect(form).toContain(text.stockLength)
    expect(form).toContain(text.measuredWeightError)
    expect(form).toContain(text.referenceDensity)
    for (const shared of [text.bladeWidth, text.selectionInset, text.wholeAllowance, text.trimmedAllowance]) expect(form).not.toContain(shared)
    expect(markup).toContain(text.bladeWidth)
    expect(form).toContain(text.saveMaterial)
    expect(form).not.toContain('unit-selector')
    const units = markup.slice(markup.indexOf('class="settings-unit-preferences"'))
    expect(units.match(/<fieldset/g)).toHaveLength(4)
    expect(units.match(/aria-pressed="true"/g)).toHaveLength(4)
    expect(units).toMatch(/aria-pressed="true"[^>]*>cm<\/button>/)
    expect(units).toMatch(/aria-pressed="true"[^>]*>g<\/button>/)
    expect(units).toMatch(/aria-pressed="true"[^>]*>in<\/button>/)
    expect(units).toMatch(/aria-pressed="true"[^>]*>oz·in²<\/button>/)
    expect(units).not.toContain('type="submit"')
    expect(units).not.toContain(text.cancel)
    expect(units).not.toContain(text.applySettings)
  })
})
