import { useEffect, useRef } from 'react'
import { Check } from 'lucide-react'

export function SaveToast({ message, dismiss }: { message: string; dismiss: () => void }) {
  const element = useRef<HTMLDivElement>(null)
  useEffect(() => {
    element.current?.showPopover?.()
    const timer = window.setTimeout(dismiss, 2000)
    return () => window.clearTimeout(timer)
  }, [dismiss])
  return <div className="save-toast" popover="manual" role="status" ref={element}><Check size={16} aria-hidden />{message}</div>
}
