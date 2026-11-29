import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { defaultPosition, emptyRows, prepareMeasurements, weighingVolumes } from '../src/domain/weighing'
import { calculateMaterialWeight } from '../src/domain/weight'
import { materialForCalculation, type MaterialProfile } from '../src/domain/material-profile'

const wood: MaterialProfile = { id: 'a', name: '楓木', diameterCm: 7.1, lengthCm: 94, weightErrorPercent: 2, referenceDensity: null }
const sample = readFileSync('src/assets/anc/拿/318-V2.anc', 'utf8')
describe('秤重階段', () => {
  it('matches machine replay on 318-V2 and leaves the nominal body unchanged', () => {
    const base = weighingVolumes(sample, wood, 5, defaultPosition)
    expect(base.whole).toBeCloseTo(1516.6085822828743, 8)
    expect(base.trimmed).toBeCloseTo(1260.150556493297, 8)
    const extra = weighingVolumes(sample, { ...wood, wholeAllowanceMm: .2, trimmedAllowanceMm: .1 }, 5, defaultPosition)
    expect(extra.whole).toBeCloseTo(1539.029500096037, 8)
    expect(extra.trimmed).toBeCloseTo(1270.9834902106957, 8)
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
  it('widens the allowed finished upper weight in grams before insetting the raw stock interval', () => {
    const material = { ...materialForCalculation(wood), weightErrorPercent: 0, volumeCm3: 2000 }
    expect(calculateMaterialWeight(material, 1000, { min: 450, max: 500 })).toEqual({ kind: 'recommended', range: { min: 903, max: 997 } })
    expect(calculateMaterialWeight(material, 1000, { min: 450, max: 500, cupAllowanceG: 5 })).toEqual({ kind: 'recommended', range: { min: 903.3, max: 1006.7 } })
  })
})
