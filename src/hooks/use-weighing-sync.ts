import { useCallback, useEffect, useState } from 'react'
import { text } from '../i18n/zh-TW'
import { sendSubmission } from '../services/cloud-weighing'
import { SheetConnectionError } from '../services/google-sheet'
import { confirmSubmission, pendingDraftKeys, readDraft, withDraft } from '../services/weighing-storage'

export type WeighingFeedback =
  | { id: string; status: 'sending' | 'failed' }
  | { id: string; status: 'confirmed' }

// Deliver saved requests even when a different bat is open on the next visit.
export function useWeighingSync(token: string | undefined, notify: (s: string) => void, expire: () => void) {
  const [request, setRequest] = useState(0)
  const retry = useCallback(() => setRequest(n => n + 1), [])
  const [feedback, setFeedback] = useState<Record<string, WeighingFeedback>>({})
  const [storageError, setStorageError] = useState(false)
  useEffect(() => {
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [retry])
  useEffect(() => {
    if (!token) return
    let active = true
    const update = (key: string, state: WeighingFeedback) => {
      if (active) setFeedback(old => ({ ...old, [key]: state }))
    }
    async function drain(access: string) {
      const keys = await pendingDraftKeys()
      if (active) setStorageError(false)
      for (const key of keys) {
        if (!active) return
        await withDraft(key, async () => {
          const { submission, revision } = await readDraft(key)
          if (!submission || !active) return
          const { id } = submission
          update(key, { id, status: 'sending' })
          try {
            await sendSubmission(access, submission)
            if (!active) return
            await confirmSubmission(key, revision, id)
            update(key, { id, status: 'confirmed' })
            if (active) notify(text.toastRecorded(submission.entries.length))
          } catch (error) {
            if (!active) return
            if (error instanceof Error && error.message === 'draftConflict') {
              // Another tab may have received the acknowledgment first.
              const current = await readDraft(key)
              if (!current.submission) {
                update(key, { id, status: 'confirmed' })
                return
              }
            }
            update(key, { id, status: 'failed' })
            if (error instanceof SheetConnectionError && ['expired', 'account'].includes(error.issue)) expire()
          }
        })
      }
    }
    void drain(token).catch(() => { if (active) setStorageError(true) })
    return () => { active = false }
  }, [token, request, notify, expire])
  return { feedback, retry, storageError }
}
