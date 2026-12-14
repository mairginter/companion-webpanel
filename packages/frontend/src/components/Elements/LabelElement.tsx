import React, { useEffect, useState } from 'react'
import { LabelElement as LabelElementType, defaultLayerFor } from '@cwp/shared'

interface Props {
  element: LabelElementType
  isContained?: boolean
}

export const LabelElement = React.memo(function LabelElement({ element, isContained }: Props) {
  const { text, style, variable } = element
  const [value, setValue] = useState<string | null>(null)
  const hostId = variable?.hostId, label = variable?.label, name = variable?.name
  useEffect(() => {
    setValue(null)
    if (!hostId || !label || !name) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      try {
        const response = await fetch('/api/module-value?' + new URLSearchParams({ hostId: hostId!, label: label!, name: name! }), { signal: controller.signal })
        if (!response.ok) throw new Error('Unavailable')
        const data = await response.json() as { value: string }
        if (!controller.signal.aborted) setValue(data.value)
      } catch { if (!controller.signal.aborted) setValue(null) }
      if (!controller.signal.aborted) timer = setTimeout(refresh, 1000)
    }
    void refresh()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [hostId, label, name])
  return (
    <div
      style={{
        ...(isContained
          ? { position: 'relative' as const, width: '100%', height: '100%' }
          : { position: 'absolute' as const, left: element.x, top: element.y,
              width: element.w, height: element.h, zIndex: (element.layer ?? defaultLayerFor(element.type)) * 1000 + (element.z ?? 0) + 100 }
        ),
        display: 'flex',
        alignItems: 'center',
        justifyContent: style?.align === 'right' ? 'flex-end' : style?.align === 'center' ? 'center' : 'flex-start',
        color: style?.color ?? '#ffffff',
        fontSize: style?.fontSize ?? 18,
        fontFamily: style?.fontFamily ?? 'Inter, system-ui, sans-serif',
        fontWeight: style?.fontWeight ?? '600',
        overflow: 'hidden',
        pointerEvents: 'none',
        userSelect: 'none',
      }}
    >
      {variable ? value ?? '—' : text}
    </div>
  )
})
