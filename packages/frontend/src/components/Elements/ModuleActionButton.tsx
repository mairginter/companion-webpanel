import { useRef, useState } from 'react'
import { defaultLayerFor, type ModuleActionElement } from '@cwp/shared'
import { useAppStore } from '../../store/useAppStore'

export function ModuleActionButton({ element, panelId, mode }: { element: ModuleActionElement; panelId: string; mode: 'view' | 'edit' }) {
  const busy = useRef(false)
  const [status, setStatus] = useState<'idle' | 'busy' | 'accepted' | 'error'>('idle')
  const [detail, setDetail] = useState('')
  const toast = useAppStore(s => s.showToast)
  async function activate() {
    if (mode !== 'view' || busy.current) return
    busy.current = true; setStatus('busy'); setDetail('')
    try {
      const response = await fetch('/api/module-action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ panelId, elementId: element.id }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error ?? 'Action failed')
      setStatus('accepted'); setDetail('Dispatched to Companion (not equipment confirmation)')
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Action unavailable'
      setStatus('error'); setDetail(message); toast({ kind: 'error', text: message })
    } finally { busy.current = false }
  }
  return <button type="button" onClick={() => void activate()} disabled={mode === 'view' && status === 'busy'} aria-label={element.text} title={detail || element.text}
    style={{ ...(mode === 'edit' ? { width: '100%', height: '100%' } : { position: 'absolute', left: element.x, top: element.y, width: element.w, height: element.h, zIndex: (element.layer ?? defaultLayerFor(element.type)) * 1000 + (element.z ?? 0) + 100 }),
      pointerEvents: mode === 'edit' ? 'none' : 'auto', background: element.color ?? '#29384b', color: '#fff', border: '2px solid ' + (status === 'error' ? '#d75d5d' : status === 'busy' ? '#e2b04b' : '#526981'), borderRadius: 7, fontWeight: 600, cursor: 'pointer', overflow: 'hidden', whiteSpace: 'normal', touchAction: 'manipulation' }}>
    {element.text}{status === 'busy' && <small style={{ display: 'block' }}>Sending…</small>}
    {status === 'error' && <small style={{ display: 'block' }}>Failed</small>}
  </button>
}
