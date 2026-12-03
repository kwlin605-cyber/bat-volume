import { afterEach, expect, it, vi } from 'vitest'
import { readCloudWoods, writeCloudWood } from '../src/services/cloud-materials'
import { sendSubmission } from '../src/services/cloud-weighing'
import { googleSheet } from '../src/config/google-sheet'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })
const url = 'https://script.google.com/macros/s/materials/exec'
const wood = { id:'a', name:'楓木', diameterCm:7, lengthCm:94, weightErrorPercent:2, referenceDensity:null, weightG:null }
it('anonymous refresh uses only the public URL and accepts a confirmed empty library', async () => {
  vi.spyOn(googleSheet, 'publicMaterialsUrl', 'get').mockReturnValue(url)
  const fetch = vi.fn().mockResolvedValue(Response.json({schema:3,materials:[]}))
  vi.stubGlobal('fetch', fetch)
  expect(await readCloudWoods()).toEqual([])
  expect(fetch).toHaveBeenCalledWith(url, expect.objectContaining({credentials:'omit'}))
  expect(fetch.mock.calls[0][1].headers).toBeUndefined()
})
it.each([{schema:1,materials:[]}, {}, {schema:3,materials:[{}]}])('rejects a malformed public response instead of offering import', async body => {
  vi.spyOn(googleSheet, 'publicMaterialsUrl', 'get').mockReturnValue(url)
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json(body)))
  await expect(readCloudWoods()).rejects.toMatchObject({issue:'script'})
})
it('requires the exact submitted values in material and weighing acknowledgments', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch',fetch)
  fetch.mockResolvedValueOnce(Response.json({done:true,response:{result:{saved:{version:'x',profile:{...wood,lengthCm:93}}}}}))
  await expect(writeCloudWood('token',{localId:'local',profile:wood,expected:null})).rejects.toMatchObject({issue:'script'})
  fetch.mockResolvedValueOnce(Response.json({done:true,response:{result:{id:'another',count:1}}}))
  await expect(sendSubmission('token',{id:'one',time:1000,wood:{materialId:'a',diameterCm:7,lengthCm:94},entries:[{rawG:2000,whole:{weightG:900,volumeCm3:1500},trimmed:null}]})).rejects.toMatchObject({issue:'script'})
})
