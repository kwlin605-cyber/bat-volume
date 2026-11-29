import { googleSheet } from '../config/google-sheet'

type ConnectionIssue = 'sdk' | 'popup' | 'cancelled' | 'denied' | 'account' | 'expired' | 'deployment' | 'script' | 'noName' | 'network'
export class SheetConnectionError extends Error {
  constructor(readonly issue: ConnectionIssue) { super(issue) }
}

interface TokenResponse { access_token?: string; scope?: string; error?: string }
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
export function requestSheetAccess(oauth: OAuthClient): Promise<string> {
  return new Promise((resolve, reject) => {
    oauth.initTokenClient({
      client_id: googleSheet.clientId, scope: googleSheet.scope, include_granted_scopes: false,
      callback: response => {
        if (response.error || !response.access_token || !response.scope?.split(' ').includes(googleSheet.scope)) {
          reject(new SheetConnectionError('denied'))
        } else resolve(response.access_token)
      },
      error_callback: error => reject(new SheetConnectionError(error.type === 'popup_closed' ? 'cancelled' : 'popup')),
    }).requestAccessToken({ prompt: 'select_account' })
  })
}

export async function readSheetName(token: string, signal: AbortSignal): Promise<string> {
  const url = 'https://script.googleapis.com/v1/scripts/' + googleSheet.deploymentId + ':run'
  const response = await fetch(url, {
    method: 'POST', signal, credentials: 'omit', redirect: 'error', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ function: 'testSheetConnection', devMode: false }),
  })
  if (response.status === 401) throw new SheetConnectionError('expired')
  if (response.status === 403) throw new SheetConnectionError('account')
  if (response.status === 404) throw new SheetConnectionError('deployment')
  if (!response.ok) throw new SheetConnectionError('network')
  const operation = await response.json()
  if (!operation?.done || operation.error) throw new SheetConnectionError('script')
  const name = operation.response?.result
  if (typeof name !== 'string' || !name.trim()) throw new SheetConnectionError('noName')
  return name
}
