import { useEffect, useRef, useState } from 'react'
import { googleSheet } from '../config/google-sheet'
import { SettingsDialog } from '../features/batch/settings-dialog'
import { text } from '../i18n/zh-TW'
import { loadGoogleAuthorization, readSheetName, requestSheetSession, SheetConnectionError } from '../services/google-sheet'
import { Button } from './ui/button'

export function GoogleSheetDialog({ onDismiss, onConnected }: { onDismiss: () => void; onConnected: (session: {token: string; expires: number}) => void }) {
  const oauth = useRef<Awaited<ReturnType<typeof loadGoogleAuthorization>> | null>(null)
  const attempt = useRef<AbortController | null>(null)
  const [reload, setReload] = useState(0)
  const [phase, setPhase] = useState<'loading' | 'ready' | 'authorizing' | 'reading' | 'loadFailed'>('loading')
  const [message, setMessage] = useState('')
  useEffect(() => {
    let active = true
    loadGoogleAuthorization().then(client => {
      if (active) { oauth.current = client; setPhase('ready') }
    }).catch(() => {
      if (active) { setMessage(text.sheetIssues.sdk); setPhase('loadFailed') }
    })
    return () => { active = false; attempt.current?.abort() }
  }, [reload])

  async function connect() {
    if (phase === 'loadFailed') {
      setPhase('loading'); setMessage(''); setReload(value => value + 1)
      return
    }
    if (!oauth.current || attempt.current) return
    const controller = new AbortController()
    attempt.current = controller
    setMessage(''); setPhase('authorizing')
    let timer: number | undefined
    try {
      const session = await requestSheetSession(oauth.current)
      if (controller.signal.aborted) return
      setPhase('reading')
      timer = window.setTimeout(() => controller.abort('timeout'), 20000)
      const name = await readSheetName(session.token, controller.signal)
      if (!controller.signal.aborted) {
        if (name === googleSheet.expectedName) onConnected(session)
        else setMessage(text.sheetMismatch(name))
      }
    } catch (error) {
      if (!controller.signal.aborted || controller.signal.reason === 'timeout') {
        setMessage(text.sheetIssues[error instanceof SheetConnectionError ? error.issue : 'network'])
      }
    } finally {
      window.clearTimeout(timer)
      attempt.current = null
      if (!controller.signal.aborted || controller.signal.reason === 'timeout') setPhase('ready')
    }
  }

  const pending = phase === 'loading' || phase === 'authorizing' || phase === 'reading'
  return <SettingsDialog title={text.sheetConnection} onDismiss={onDismiss}>
    <p>{text.sheetTestHint}</p>
    <div className="material-actions">
      <Button type="button" disabled={pending} onClick={connect}>
        {phase === 'loadFailed' ? text.sheetRetry : text.sheetAuthorize}
      </Button>
    </div>
    <p className="wood-status" role="status">{pending ? text.sheetProgress[phase] : message}</p>
  </SettingsDialog>
}
