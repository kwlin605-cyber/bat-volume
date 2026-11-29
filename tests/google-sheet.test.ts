import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { googleSheet } from '../src/config/google-sheet'
import { readSheetName, requestSheetAccess } from '../src/services/google-sheet'

afterEach(() => vi.unstubAllGlobals())

describe('private spreadsheet connection', () => {
  it('calls the published function with the access token and reads its actual result', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ done: true, response: { result: '另一份表' } }))
    vi.stubGlobal('fetch', fetch)
    const signal = new AbortController().signal
    expect(await readSheetName('test-token', signal)).toBe('另一份表')
    const [url, options] = fetch.mock.calls[0]
    expect(url).toBe('https://script.googleapis.com/v1/scripts/' + googleSheet.deploymentId + ':run')
    expect(options).toMatchObject({ method: 'POST', signal, headers: { Authorization: 'Bearer test-token' } })
    expect(JSON.parse(options.body)).toEqual({ function: 'testSheetConnection', devMode: false })
  })

  it.each([
    [200, { done: true, response: {} }, 'noName'],
    [200, { done: true, error: { details: [] } }, 'script'],
    [200, { done: false }, 'script'],
    [401, {}, 'expired'], [403, {}, 'account'], [404, {}, 'deployment'], [503, {}, 'network'],
  ])('handles status %i, operation %j as %s', async (status, body, issue) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body, { status: Number(status) })))
    await expect(readSheetName('test-token', new AbortController().signal)).rejects.toMatchObject({ issue })
  })

  it('requires the spreadsheet scope and a token from the OAuth popup', async () => {
    for (const scope of ['email', googleSheet.scope]) {
      const promise = requestSheetAccess({ initTokenClient: config => ({
        requestAccessToken() { config.callback({ access_token: 'test-token', scope }) },
      }) })
      if (scope === googleSheet.scope) await expect(promise).resolves.toBe('test-token')
      else await expect(promise).rejects.toMatchObject({ issue: 'denied' })
    }
  })

  it('returns the configured spreadsheet name through the Apps Script function boundary', () => {
    const openById = vi.fn(() => ({ getName: () => '實際表名' }))
    const getProperty = vi.fn(() => ' example-id ')
    const script = readFileSync('apps-script/testSheetConnection.gs', 'utf8')
    const result = runInNewContext(script + '\ntestSheetConnection()', {
      PropertiesService: { getScriptProperties: () => ({ getProperty }) },
      SpreadsheetApp: { openById },
    })
    expect(getProperty).toHaveBeenCalledWith('SPREADSHEET_ID')
    expect(openById).toHaveBeenCalledWith('example-id')
    expect(result).toBe('實際表名')
  })
})
