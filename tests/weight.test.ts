import { describe, expect, it } from 'vitest'
import { measuredCorrection, calculateMaterialWeight, estimateBatWeight, materialDensity, type MaterialSettings } from '../src/domain/weight'
import { initialMaterialSettings, materialStorage } from '../src/config/weight'
import { readMaterialLibrary, saveMaterialLibrary } from '../src/services/material-storage'
import type { SettingsStorage } from '../src/services/settings-storage'
import { materialForCalculation, saveProfile } from '../src/domain/material-profile'
import { parseRequirement } from '../src/features/batch/weight-input'

const material: MaterialSettings = { referenceDensity: 0.7, volumeCm3: 3000, weightG: null, weightErrorPercent: 0 }
describe('estimated bat weight', () => {
  it('works without material volume or weight, and reflects the adjustable reference density', () => {
    expect(estimateBatWeight(initialMaterialSettings, 1000)).toBeNull()
    expect(estimateBatWeight({ ...initialMaterialSettings, referenceDensity: 0.8 }, 1000)).toBe(800)
    expect(estimateBatWeight({ ...initialMaterialSettings, volumeCm3: null, weightG: 1800 }, 1000)).toBeNull()
  })
  it('does not infer a cylinder volume from the raw weight alone', () => {
    expect(estimateBatWeight({ ...initialMaterialSettings, weightG: 1800 }, 1000)).toBeNull()
  })
  it('uses actual density only when both material measurements are present', () => {
    expect(estimateBatWeight(material, 1000)).toBe(700)
    expect(estimateBatWeight({ ...material, weightG: 1800 }, 1000)).toBe(600)
  })
  it('preserves precision and handles missing or invalid geometry without inventing a weight', () => {
    expect(estimateBatWeight(material, 1129.9491175359196)).toBe(1129.9491175359196 * 0.7)
    expect(estimateBatWeight(initialMaterialSettings, null)).toBeNull()
    expect(estimateBatWeight(initialMaterialSettings, -1)).toBeNull()
    expect(estimateBatWeight({ ...material, referenceDensity: 2 }, Number.MAX_VALUE)).toBeNull()
  })
})
describe('material weight calculations', () => {
  it('uses reference density until both material measurements are supplied', () => {
    expect(materialDensity(initialMaterialSettings)).toBeNull()
    expect(materialDensity(material)).toBe(0.7)
    expect(materialDensity({ ...material, volumeCm3: null, weightG: 1800 })).toBe(0.7)
    expect(materialDensity({ ...material, weightG: 1800 })).toBe(0.6)
    expect(calculateMaterialWeight(material, null, null)).toEqual({ kind: 'reference', weightG: 2100 })
    expect(calculateMaterialWeight({ ...material, weightG: 1800 }, 1000, null)).toEqual({ kind: 'reference', weightG: 1800 })
    expect(calculateMaterialWeight({ ...material, referenceDensity: 0.8 }, 1000, null)).toEqual({ kind: 'reference', weightG: 2400 })
  })
  it('derives a range from retained bat volume, independently of current material density', () => {
    const target = { min: 600, max: 650 }
    const expected = { kind: 'recommended', range: { min: 1800, max: 1950 } }
    expect(calculateMaterialWeight(material, 1000, target)).toEqual(expected)
    expect(calculateMaterialWeight({ ...material, referenceDensity: 0.9, weightG: 2500 }, 1000, target)).toEqual(expected)
    expect(calculateMaterialWeight(material, 3000, { min: 650, max: 650 })).toEqual({ kind: 'recommended', range: { min: 650, max: 650 } })
  })
  it.each([-3, 0, 5])('reverses a measured error of %s percent to meet the original target', error => {
    const target = { min: 600.123, max: 650.789 }
    const value = calculateMaterialWeight({ ...material, weightErrorPercent: error }, 1000, target)
    if (value.kind !== 'recommended') throw new Error('Expected range')
    const factor = 1 + error / 100
    expect(value.range.min).toBeCloseTo(600.123 * 3 / factor, 10)
    expect(value.range.max).toBeCloseTo(650.789 * 3 / factor, 10)
    expect(value.range.min * (1000 / 3000) * factor).toBeCloseTo(target.min, 10)
    expect(value.range.max * (1000 / 3000) * factor).toBeCloseTo(target.max, 10)
    expect(target).toEqual({ min: 600.123, max: 650.789 })
  })
  it('corrects estimates and equal targets in opposite directions without changing actual raw measurements', () => {
    const settings = { ...material, weightG: 1800, weightErrorPercent: -3 }
    expect(materialDensity(settings)).toBe(0.6)
    expect(estimateBatWeight(settings, 1000)).toBe(582)
    expect(calculateMaterialWeight(settings, 1000, null)).toEqual({ kind: 'reference', weightG: 1800 })
    expect(calculateMaterialWeight(settings, 1000, { min: 800, max: 800 })).toEqual({ kind: 'recommended', range: { min: 800 * (3 / 0.97), max: 800 * (3 / 0.97) } })
  })
  it('treats blank correction as zero, requires density only for estimates, and allows targets without density', () => {
    expect(estimateBatWeight({ ...material, weightErrorPercent: null }, 1000)).toBe(700)
    expect(estimateBatWeight({ ...material, weightErrorPercent: 5 }, 1000)).toBe(735)
    const noDensity = { ...initialMaterialSettings, volumeCm3: 3000 }
    expect(calculateMaterialWeight(noDensity, 1000, null)).toEqual({ kind: 'unavailable', reason: 'invalidWeight' })
    expect(calculateMaterialWeight(noDensity, 1000, { min: 800, max: 850 })).toEqual({ kind: 'recommended', range: { min: 2400, max: 2550 } })
    expect(estimateBatWeight({ ...noDensity, weightG: 2400, weightErrorPercent: -3 }, 1000)).toBe(776)
    expect(estimateBatWeight({ ...material, weightErrorPercent: -100 }, 1000)).toBeNull()
  })
  it.each([-100, -101, NaN, Infinity])('rejects an unusable error %s instead of producing invalid weight', error => {
    expect(calculateMaterialWeight({ ...material, weightErrorPercent: error }, 1000, { min: 600, max: 650 })).toEqual({ kind: 'unavailable', reason: 'invalidWeight' })
  })
  it('retains precision and rejects arithmetic overflow', () => {
    const value = calculateMaterialWeight(material, 1129.9491175359196, { min: 600.123, max: 650.789 })
    if (value.kind !== 'recommended') throw new Error('Expected range')
    expect(value.range.min).toBe(600.123 * (3000 / 1129.9491175359196))
    expect(value.range.max).toBe(650.789 * (3000 / 1129.9491175359196))
    expect(calculateMaterialWeight({ ...material, volumeCm3: Number.MAX_VALUE }, 1, { min: 600, max: 650 })).toEqual({ kind: 'unavailable', reason: 'invalidWeight' })
    expect(calculateMaterialWeight({ ...material, volumeCm3: Number.MAX_VALUE, referenceDensity: 2 }, null, null)).toEqual({ kind: 'unavailable', reason: 'invalidWeight' })
  })
  it('does not invent volume or recommend material smaller than the retained bat', () => {
    const target = { min: 600, max: 650 }
    expect(calculateMaterialWeight({ ...material, volumeCm3: null, weightG: 1800 }, 1000, target)).toEqual({ kind: 'unavailable', reason: 'missingMaterialVolume' })
    expect(calculateMaterialWeight(material, null, target)).toEqual({ kind: 'unavailable', reason: 'missingBatVolume' })
    expect(calculateMaterialWeight(material, 3100, target)).toEqual({ kind: 'unavailable', reason: 'materialTooSmall' })
    expect(calculateMaterialWeight(material, 1000, { min: 700, max: 600 })).toEqual({ kind: 'unavailable', reason: 'invalidWeight' })
  })
})

describe('requirement draft validation', () => {
  it('allows equal limits, decimals and explicit clearing', () => {
    expect(parseRequirement('600.12', '650.789')).toEqual({ range: { min: 600.12, max: 650.789 } })
    expect(parseRequirement('650', '650')).toEqual({ range: { min: 650, max: 650 } })
    expect(parseRequirement('', ' ')).toEqual({ range: null })
  })
  it.each([['', '650'], ['600', ''], ['0', '650'], ['-1', '650'], ['Infinity', '700'], ['NaN', '700']])('rejects incomplete or nonpositive input %s / %s', (min, max) => {
    expect(parseRequirement(min, max).error).toBe('positive')
  })
  it('automatically orders limits regardless of input sequence', () => { expect(parseRequirement('650', '600')).toEqual({ range: { min: 600, max: 650 } }) })
})

describe('named cylinder profiles', () => {
  const profile = { id: 'maple', name: '楓木', diameterCm: 7, lengthCm: 90, referenceDensity: 0.75, weightErrorPercent: -3.25 }
  const empty = { profiles: [], selectedId: null }
  const first = saveProfile(empty, profile)
  function memory(raw: string | null = null): SettingsStorage {
    const values = new Map<string, string>(raw === null ? [] : [[materialStorage.key, raw]])
    return { getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value) } }
  }
  it('starts empty and ignores previous single-material settings', () => {
    for (const version of [1, 2, 3, 999]) {
      expect(readMaterialLibrary(memory(JSON.stringify({ version, settings: material }))).library).toEqual(empty)
    }
    expect(readMaterialLibrary(memory(JSON.stringify({ version: 4, library: first, ownerDevice: true }))).library).toEqual(empty)
    expect(readMaterialLibrary(memory()).library).toEqual(empty)
    expect(materialForCalculation(null).volumeCm3).toBeNull()
  })
  it('restores all named sizes, the selected identity and full-precision corrections', () => {
    const second = { ...profile, id: 'ash', name: '白蠟', diameterCm: 8, lengthCm: 92, referenceDensity: null }
    const both = saveProfile(first, second)
    const updated = saveProfile(both, { ...profile, name: '短楓木', weightErrorPercent: 1.234567 })
    expect(both.selectedId).toBe(second.id)
    expect(updated.selectedId).toBe(second.id)
    expect(updated.profiles[0]).toMatchObject({ name: '短楓木', weightErrorPercent: 1.234567 })
    expect(updated.profiles[1]).toEqual(second)
    const storage = memory()
    expect(saveMaterialLibrary(storage, updated)).toBe(true)
    expect(readMaterialLibrary(storage)).toEqual({ library: updated, unavailable: false })
    const raw = JSON.parse(storage.getItem(materialStorage.key)!)
    expect(raw.library.profiles[0]).not.toHaveProperty('volumeCm3')
    expect(materialForCalculation(profile).volumeCm3).toBeCloseTo(Math.PI * 3.5 ** 2 * 90, 10)
  })
  it('rejects invalid dimensions, duplicate identities, dangling selection and invalid corrections', () => {
    for (const invalid of [
      { ...first, profiles: [profile, profile] }, { ...first, selectedId: 'missing' },
      ...[{ lengthCm: 0 }, { diameterCm: -1 }, { weightErrorPercent: -100 }, { name: '   ' }, { diameterCm: 1e308 }]
        .map(change => ({ ...first, profiles: [{ ...profile, ...change }] })),
    ]) {
      expect(saveMaterialLibrary(memory(), invalid)).toBe(false)
      expect(readMaterialLibrary(memory(JSON.stringify({ version: materialStorage.version, library: invalid }))).library).toEqual(empty)
    }
    expect(readMaterialLibrary(memory('{')).library).toEqual(empty)
    const blocked = { getItem() { throw new Error() }, setItem() { throw new Error() } }
    expect(readMaterialLibrary(blocked)).toEqual({ library: empty, unavailable: true })
    expect(saveMaterialLibrary(blocked, first)).toBe(false)
  })
  it('persists only the profile fields, excluding temporary measurements and file targets', () => {
    const storage = memory()
    const draft = { ...profile, weightG: 2000, finishedG: 850, requirements: { bat: { min: 850, max: 850 } } }
    expect(saveMaterialLibrary(storage, saveProfile(empty, draft))).toBe(true)
    expect(readMaterialLibrary(storage).library).toEqual(first)
    expect(storage.getItem(materialStorage.key)).not.toContain('weightG')
    expect(materialForCalculation(draft).weightG).toBeNull()
    expect(materialForCalculation(draft, 2100).weightG).toBe(2100)
  })
  const size = { lengthMm: 900, maximumDiameterMm: 70 }
  it.each([[901, 70, 'materialTooShort'], [900, 70.01, 'materialTooThin'], [901, 71, 'materialTooShortAndThin']])(
    'rejects insufficient stock even when its volume would be enough', (lengthMm, maximumDiameterMm, reason) => {
      const dims = { lengthMm: Number(lengthMm), maximumDiameterMm: Number(maximumDiameterMm) }
      const material = materialForCalculation(profile)
      expect(calculateMaterialWeight(material, 1200, { min: 800, max: 800 }, dims)).toEqual({ kind: 'unavailable', reason })
      expect(measuredCorrection(material, 1200, dims, 2000, 800)).toBeNull()
    })
  it('accepts exact-fit stock and calibrates from the raw measurement independently of previous corrections', () => {
    const stock = materialForCalculation(profile)
    const volume = stock.volumeCm3! / 3
    const correction = measuredCorrection(stock, volume, size, 2400, 816)!
    expect(correction).toBeCloseTo(2, 11)
    expect(measuredCorrection({ ...stock, weightErrorPercent: correction }, volume, size, 2400, 816)).toBe(correction)
    const result = calculateMaterialWeight({ ...stock, weightErrorPercent: correction }, volume, { min: 816, max: 816 }, size)
    expect(result.kind).toBe('recommended')
    if (result.kind === 'recommended') expect(result.range.min).toBeCloseTo(2400, 10)
    expect(measuredCorrection(stock, volume, size, 0, 816)).toBeNull()
  })
})
