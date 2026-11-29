import { googleSheet } from '../config/google-sheet'

type ConnectionIssue = 'sdk' | 'popup' | 'cancelled' | 'denied' | 'account' | 'expired' | 'deployment' | 'publicEndpoint' | 'script' | 'noName' | 'network'
export class SheetConnectionError extends Error {
  constructor(readonly issue: ConnectionIssue) { super(issue) }
}

interface TokenResponse { expires_in?: number | string; access_token?: string; scope?: string; error?: string }
interface OAuthClient {
  initTokenClient(config: {
    client_id: string; scope: string; include_granted_scopes: boolean
    callback: (response: TokenResponse) => void
    error_callback: (failure: { type: string }) => void
  }): { requestAccessToken(options: { prompt: string }): void }
}

const getOAuth = () => (window as Window & { google?: { accounts?: { oauth2?: OAuthClient } } }).google?.accounts?.oauth2
let loading: Promise<OAuthClient> | undefined

export function loadGoogleAuthorization(): Promise<OAuthClient> {
  const available = getOAuth()
  if (available) return Promise.resolve(available)
  if (!loading) loading = new Promise<OAuthClient>((resolve, reject) => {
    const script = document.createElement('script')
    const fail = () => {
      window.clearTimeout(timer)
      script.remove()
      reject(new SheetConnectionError('sdk'))
    }
    const timer = window.setTimeout(fail, 15000)
    script.onload = () => {
      window.clearTimeout(timer)
      const client = getOAuth()
      if (client) resolve(client)
      else fail()
    }
    script.onerror = fail
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    document.head.append(script)
  }).catch(error => { loading = undefined; throw error })
  return loading
}

// Call directly from a click so the browser can open Google's account chooser.
export function requestSheetSession(oauth: OAuthClient): Promise<{ token: string; expires: number }> {
  return new Promise((resolve, reject) => {
    oauth.initTokenClient({
      client_id: googleSheet.clientId, scope: googleSheet.scope, include_granted_scopes: false,
      callback: response => {
        if (response.error || !response.access_token || !response.scope?.split(' ').includes(googleSheet.scope)) {
          reject(new SheetConnectionError('denied'))
        } else resolve({ token: response.access_token, expires: Date.now() + (Number(response.expires_in) || 3600) * 1000 })
      },
      error_callback: error => reject(new SheetConnectionError(error.type === 'popup_closed' ? 'cancelled' : 'popup')),
    }).requestAccessToken({ prompt: 'select_account' })
  })
}

export async function requestSheetAccess(oauth: OAuthClient): Promise<string> {
  return (await requestSheetSession(oauth)).token
}

export async function runSheet(token: string, fn: string, parameters: unknown[] = [], signal = AbortSignal.timeout(25000)): Promise<unknown> {
  const url = 'https://script.googleapis.com/v1/scripts/' + googleSheet.deploymentId + ':run'
  const response = await fetch(url, {
    method: 'POST', signal, credentials: 'omit', redirect: 'error', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ function: fn, devMode: false, ...(parameters.length ? { parameters } : {}) }),
  })
  if (response.status === 401) throw new SheetConnectionError('expired')
  if (response.status === 403) throw new SheetConnectionError('account')
  if (response.status === 404) throw new SheetConnectionError('deployment')
  if (!response.ok) throw new SheetConnectionError('network')
  const operation = await response.json()
  if (!operation?.done || operation.error) throw new SheetConnectionError('script')
  return operation.response?.result
}

export async function readSheetName(token: string, signal: AbortSignal): Promise<string> {
  const name = await runSheet(token, 'testSheetConnection', [], signal)
  if (typeof name !== 'string' || !name.trim()) throw new SheetConnectionError('noName')
  return name
}
