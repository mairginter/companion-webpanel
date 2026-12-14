/**
 * AddElementMenu.tsx
 *
 * Kleines Popup-Menü mit 3 Einträgen (CompanionButton, Label, Shape).
 * Wird von Toolbar-+ und Canvas-Rechtsklick geöffnet.
 * canvasPos = Zielposition auf dem Canvas — linke obere Ecke des neuen Elements.
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../../store/useAppStore'
import type { AnyElement, CompanionRef } from '@cwp/shared'
import { compactLayout } from '../../utils/pickerUtils'
import { CompanionButtonPickerDialog } from './CompanionButtonPickerDialog'
import { ChannelStripWizard } from './ChannelStripWizard'
import { ModuleItemPicker } from './ModuleItemPicker'
import { VirtualCompanionDeckWizard } from './VirtualCompanionDeckWizard'

export interface AddElementMenuProps {
  /** Bildschirm-Position des Popups (clientX/clientY oder Button-Anker) */
  screenPos: { x: number; y: number }
  /** Zielposition auf dem Canvas — Element wird hier zentriert platziert */
  canvasPos: { x: number; y: number }
  panelId: string
  onClose: () => void
}

function makeDefault(
  type: 'companionButton' | 'label' | 'shape',
  canvasPos: { x: number; y: number },
  ref?: { hostId: string; page: number; row: number; col: number },
): AnyElement {
  const id = crypto.randomUUID()
  const x = Math.round(canvasPos.x), y = Math.round(canvasPos.y)
  if (type === 'label') {
    return { id, type, x, y, w: 200, h: 40, z: 0, text: 'Label', style: {} }
  }
  if (type === 'shape') {
    return { id, type, x, y, w: 160, h: 100, z: -1,
      style: { fill: '#1a2030', stroke: '#2a3344', strokeWidth: 1, borderRadius: 6 } }
  }
  // companionButton — ref wird vom Picker geliefert
  return { id, type: 'companionButton', x, y, w: 72, h: 72, z: 0,
    ref: ref!,
    render: { textAlign: 'center', showText: true, showBgColor: true },
  }
}

export function AddElementMenu({ screenPos, canvasPos, panelId, onClose }: AddElementMenuProps) {
  const { t } = useTranslation()
  const addElement = useAppStore((s) => s.addElement)
  const settings = useAppStore((s) => s.settings)
  const sessionStatus = useAppStore((s) => s.sessionStatus)
  const menuRef = useRef<HTMLDivElement>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [moduleOpen, setModuleOpen] = useState(false)
  const [wizardOpen, setWizardOpen] = useState(false)
  const [deckWizardOpen, setDeckWizardOpen] = useState(false)

  const MENU_ITEMS = [
    { type: 'moduleItem' as const, label: 'Module item', icon: '◇' },
    { type: 'companionButton' as const,       label: t('addElement.companionButton'), icon: '⊞' },
    { type: 'virtualCompanionDeck' as const,  label: t('addElement.virtualDeck'),     icon: '\u25a6' },
    { type: 'channelStrip' as const,          label: t('addElement.channelStrip'),    icon: '🎚' },
    { type: 'label' as const,                 label: t('addElement.label'),           icon: 'T' },
    { type: 'shape' as const,                 label: t('addElement.shape'),           icon: '▭' },
  ]

  // Schließen bei Klick außerhalb (nur wenn Picker/Wizard nicht offen)
  useEffect(() => {
    if (moduleOpen || pickerOpen || wizardOpen || deckWizardOpen) return
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [moduleOpen, pickerOpen, wizardOpen, deckWizardOpen, onClose])

  const handleSelect = (type: 'moduleItem' | 'companionButton' | 'virtualCompanionDeck' | 'channelStrip' | 'label' | 'shape') => {
    if (type === 'moduleItem') { setModuleOpen(true); return }
    if (type === 'companionButton') {
      setPickerOpen(true)
      return
    }
    if (type === 'virtualCompanionDeck') {
      setDeckWizardOpen(true)
      return
    }
    if (type === 'channelStrip') {
      setWizardOpen(true)
      return
    }
    addElement(panelId, makeDefault(type, canvasPos))
    onClose()
  }

  const handlePickerConfirm = (refs: CompanionRef[]) => {
    const positions = compactLayout(
      refs.map((r) => ({ row: r.row, col: r.col })),
      canvasPos,
      72,
    )
    refs.forEach((ref, i) => {
      const pos = positions[i] ?? canvasPos
      addElement(panelId, makeDefault('companionButton', pos, ref))
    })
    onClose()
  }

  const handleWizardConfirm = (draft: Omit<import('@cwp/shared').ChannelStripElement, 'id'>) => {
    const id = crypto.randomUUID()
    addElement(panelId, { id, ...draft } as import('@cwp/shared').AnyElement)
    onClose()
  }

  const handleDeckWizardConfirm = (draft: Omit<import('@cwp/shared').VirtualCompanionDeckElement, 'id'>) => {
    const id = crypto.randomUUID()
    addElement(panelId, { id, ...draft } as import('@cwp/shared').AnyElement)
    onClose()
  }

  return (
    <>
      <div
        ref={menuRef}
        style={{
          position: 'fixed',
          left: screenPos.x,
          top: screenPos.y,
          background: '#1a2030',
          border: '1px solid #2a3344',
          borderRadius: 8,
          boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
          zIndex: 1000,
          minWidth: 180,
          overflow: 'hidden',
          userSelect: 'none',
        }}
      >
        <div style={{ padding: '6px 0' }}>
          {MENU_ITEMS.map(({ type, label, icon }) => (
            <div
              key={type}
              onClick={() => handleSelect(type)}
              style={{
                display: 'flex', alignItems: 'center', gap: 10,
                padding: '9px 14px',
                fontSize: 13, color: '#e9edf2', cursor: 'pointer',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = '#243040')}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
            >
              <span style={{ fontSize: 14, color: '#4a9eff', width: 16, textAlign: 'center' }}>{icon}</span>
              {label}
            </div>
          ))}
        </div>
      </div>

      {moduleOpen && <ModuleItemPicker onClose={onClose} onConfirm={(variable, text) => {
        const id = globalThis.crypto?.randomUUID?.() ?? 'module-' + Date.now() + '-' + Math.random().toString(36).slice(2)
        addElement(panelId, { id, type: 'label', x: Math.round(canvasPos.x), y: Math.round(canvasPos.y), w: 200, h: 40, z: 0, text, variable, style: {} })
        onClose()
      }} onAction={(action, text) => {
        const id = globalThis.crypto?.randomUUID?.() ?? 'action-' + Date.now() + '-' + Math.random().toString(36).slice(2)
        addElement(panelId, { id, type: 'moduleAction', x: Math.round(canvasPos.x), y: Math.round(canvasPos.y), w: 120, h: 64, z: 0, text, action })
        onClose()
      }} />}

      {pickerOpen && (
        <CompanionButtonPickerDialog
          onConfirm={handlePickerConfirm}
          onClose={() => { setPickerOpen(false); onClose() }}
          initialGridCols={settings?.hosts.find((h) => sessionStatus[h.id] === 'connected')?.gridCols}
          initialGridRows={settings?.hosts.find((h) => sessionStatus[h.id] === 'connected')?.gridRows}
        />
      )}

      {wizardOpen && (
        <ChannelStripWizard
          canvasPos={canvasPos}
          onConfirm={handleWizardConfirm}
          onClose={() => { setWizardOpen(false); onClose() }}
        />
      )}

      {deckWizardOpen && (
        <VirtualCompanionDeckWizard
          canvasPos={canvasPos}
          onConfirm={handleDeckWizardConfirm}
          onClose={() => { setDeckWizardOpen(false); onClose() }}
        />
      )}
    </>
  )
}
