import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { wholeStockPreview } from '../src/domain/machined-stock'
import { defaultPosition, emptyRows, prepareMeasurements, rawInputOz, weighingVolumes } from '../src/domain/weighing'
import { calculateMaterialWeight } from '../src/domain/weight'
import { materialForCalculation, type MaterialProfile } from '../src/domain/material-profile'

const wood: MaterialProfile = { id: 'a', name: '楓木', diameterCm: 7.1, lengthCm: 94, weightErrorPercent: 2, referenceDensity: null }
const sample = readFileSync('src/assets/anc/拿/318-V2.anc', 'utf8')
describe('秤重階段', () => {
  it('matches machine replay on 318-V2 and leaves the nominal body unchanged', () => {
    const base = weighingVolumes(sample, wood, 5, defaultPosition)
    expect(base.whole).toBeCloseTo(1516.6085822828743, 8)
    expect(base.trimmed).toBeCloseTo(1260.150556493297, 8)
    const extra = weighingVolumes(sample, wood, 5, defaultPosition, { wholeAllowanceMm: .2, trimmedAllowanceMm: .1, insetPercent: 3 })
    expect(extra.whole).toBeCloseTo(1539.029500096037, 8)
    expect(extra.trimmed).toBeCloseTo(1270.9834902106957, 8)
  })
  it('draws both stock ends and increases only the uncut tail when 318-V2 stock is lengthened', () => {
    const first = wholeStockPreview(sample, wood, 5, defaultPosition)!
    const longer = wholeStockPreview(sample, {...wood,lengthCm:95}, 5, defaultPosition)!
    expect(first.profile.range).toEqual({low:0,high:940})
    expect(first.profile.points.at(-1)?.radius).toBe(35.5)
    expect(first.cuts.low).toBeCloseTo(7.5, 9)
    expect(first.rightUncutFrom).toBeGreaterThan(first.cuts.high!)
    expect(first.rightUncutFrom).toBeCloseTo(882.5, 9)
    expect(longer.cuts.low).toBe(first.cuts.low)
    expect(longer.profile.range.high - longer.rightUncutFrom!).toBeCloseTo(10 + 940 - first.rightUncutFrom!, 10)
  })
  it('uses the last actual cut, including blade width and sloped retraction, and ignores travel above the stock', () => {
    const program = 'G0 Y10 Z5\nM3\nG1 Y50\nG1 Y70 Z15\nG1 Y90 Z20'
    const stock = {...wood, lengthCm:10,diameterCm:2}
    const preview = wholeStockPreview(program, stock, 4, {fixtureY:2,reference:'left'})!
    expect(preview.profile.range).toEqual({low:0,high:100})
    expect(preview.rightUncutFrom).toBeCloseTo(62, 10)
    const flush = wholeStockPreview(program, {...stock,lengthCm:5}, 4, defaultPosition)!
    expect(flush.rightUncutFrom).toBe(flush.profile.range.high)
  })
  it('shows a full cylinder and the entire uncut length when the tool misses the stock', () => {
    const stock = {...wood, lengthCm:10,diameterCm:2}
    for (const path of ['G0 Y-30 Z5\nM3\nG1 Y-20', 'G0 Y10 Z20\nM3\nG1 Y50']) {
      const view = wholeStockPreview(path, stock, 4, defaultPosition)!
      expect(view.profile.range).toEqual({low:0,high:100})
      expect(view.profile.points.every(p => p.radius === 10)).toBe(true)
      expect(view.cuts.low).toBeUndefined()
      expect(view.rightUncutFrom).toBe(0)
    }
  })
  it('retains untouched stock across gaps and ignores feeds after spindle stop', () => {
    const anc = 'G0 Y10 Z10\nM3\nG1 Y20 Z10\nG0 Y40\nG1 Y50\nM5\nG1 Y80 Z1'
    const v = weighingVolumes(anc, { ...wood, diameterCm: 4, lengthCm: 10 }, 0, defaultPosition)
    expect(v.whole).toBeCloseTo(Math.PI * (80 * 400 + 20 * 100) / 1000, 10)
    expect(weighingVolumes('G0 Y10 Z10\nM3\nG1 Y10 Z10', wood, 5, defaultPosition).whole).toBeNull()
    expect(v.trimmed).toBeCloseTo(Math.PI * 20 * 400 / 1000, 10)
    const offset = weighingVolumes(anc, { ...wood, diameterCm: 4, lengthCm: 10 }, 4, { fixtureY: 50, reference: 'left' })
    expect(offset.whole).toBeCloseTo(Math.PI * (96 * 400 + 4 * 100) / 1000, 10)
  })
  it('saves only paired measurements and requires the selected volume', () => {
    const rows = emptyRows()
    rows[0].raw = '2100'
    const volumes = { whole: 1500, trimmed: null }
    expect(prepareMeasurements(rows, volumes)).toEqual({ error: 'pairRequired' })
    rows[1] = { raw: '2000', whole: '930', trimmed: '' }
    const whole = { weightG: 930, volumeCm3: 1500 }
    expect(prepareMeasurements(rows, volumes)).toEqual({ measurements: [{ rawG: 2000, whole, trimmed: null }] })
    rows[1].trimmed = '870'
    expect(prepareMeasurements(rows, volumes)).toEqual({ error: 'noStageVolume' })
    const trimmed = { weightG: 870, volumeCm3: 1260 }
    rows[2] = { raw:'2050', whole:'', trimmed:'870' }
    expect(prepareMeasurements(rows, {whole:1500,trimmed:1260})).toEqual({measurements:[
      {rawG:2000,whole,trimmed}, {rawG:2050,whole:null,trimmed},
    ]})
    rows[1].whole = '-2'
    expect(prepareMeasurements(rows, volumes)).toEqual({error:'invalidPositiveNumber'})
  })
  it('holds a stick with hidden trimmed weight until both of its stages can be sent together', () => {
    const rows = emptyRows()
    rows[0] = { raw: '1900', whole: '900', trimmed: '800' }
    rows[1] = { raw: '2000', whole: '920', trimmed: '' }
    const volumes = { whole: 1500, trimmed: 1200 }
    expect(prepareMeasurements(rows, volumes, false).measurements).toEqual([
      { rawG: 2000, whole: { weightG: 920, volumeCm3: 1500 }, trimmed: null },
    ])
    expect(prepareMeasurements([rows[0]], volumes, false)).toEqual({ error: 'hiddenDraftRows' })
    expect(prepareMeasurements([rows[0]], volumes, true).measurements?.[0].trimmed).toEqual({ weightG: 800, volumeCm3: 1200 })
  })

  it('keeps ounce input in drafts and saves gram values without display rounding', () => {
    const row = { ...emptyRows()[0], raw: '80.1234', whole: '932.17' }
    const volumes = { whole: 1500, trimmed: null }
    expect(rawInputOz(row)).toBe('80.1234')
    expect(prepareMeasurements([row], volumes).measurements?.[0].rawG).toBe(80.1234 * 28.349523125)
    const old = { raw: '2231.73189', whole: '932.17', trimmed: '' }
    expect(Number(rawInputOz(old))).toBeCloseTo(2231.73189 / 28.349523125, 10)
    expect(prepareMeasurements([old], volumes).measurements?.[0].rawG).toBe(2231.73189)
    expect(prepareMeasurements([{ ...row, raw: '1e308' }], volumes)).toEqual({ error: 'invalidPositiveNumber' })
  })
  it('widens the allowed finished upper weight in grams before insetting the raw stock interval', () => {
    const material = { ...materialForCalculation(wood), weightErrorPercent: 0, volumeCm3: 2000 }
    expect(calculateMaterialWeight(material, 1000, { min: 450, max: 500 })).toEqual({ kind: 'recommended', range: { min: 903, max: 997 } })
    expect(calculateMaterialWeight(material, 1000, { min: 450, max: 500, cupAllowanceG: 5 })).toEqual({ kind: 'recommended', range: { min: 903.3, max: 1006.7 } })
  })
})
