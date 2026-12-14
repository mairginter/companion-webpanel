import { useState } from 'react'
import type { ModuleActionValue } from '@cwp/shared'

type Scalar = string | number | boolean
type Value = ModuleActionValue
export interface ModuleOption {
  id: string
  type: string
  label?: string
  tooltip?: string
  default?: Value
  choices?: { id: Scalar; label: string }[]
  min?: number
  max?: number
  step?: number
  range?: boolean
  multiline?: boolean
  allowCustom?: boolean
  value?: string
}
const field = { background: '#121821', color: '#e9edf2', border: '1px solid #39465a', borderRadius: 5, padding: 8, width: '100%', boxSizing: 'border-box' as const }

export function defaultOptions(options: ModuleOption[]): Record<string, Value> {
  return Object.fromEntries(options.filter(o => o.type !== 'static-text').map(o => [o.id, o.default !== undefined ? o.default : (o.type === 'checkbox' ? false : o.type === 'multidropdown' ? [] : o.type === 'number' ? o.min ?? 0 : '')]))
}

export function ModuleOptions({ title, options, onConfirm }: { title: string; options: ModuleOption[]; onConfirm?: (values: Record<string, Value>) => void }) {
  const [values, setValues] = useState(() => defaultOptions(options))
  const set = (id: string, value: Value) => setValues(v => ({ ...v, [id]: value }))
  const supported = options.every(o => ['static-text', 'checkbox', 'number', 'dropdown', 'multidropdown', 'textinput', 'internal:custom_variable'].includes(o.type))
  const valid = options.every(o => o.type !== 'dropdown' || o.allowCustom || (o.choices ?? []).some(c => c.id === values[o.id])) && options.every(o => o.type !== 'number' || (typeof values[o.id] === 'number' && Number.isFinite(values[o.id]) && (o.min === undefined || Number(values[o.id]) >= o.min) && (o.max === undefined || Number(values[o.id]) <= o.max)))
  return <section style={{ borderTop: '1px solid #39465a', paddingTop: 12, display: 'grid', gap: 10 }}>
    <strong>{title}</strong>
    {options.length === 0 && <span>No parameters required.</span>}
    {options.map((o, i) => {
      const value = values[o.id]
      if (o.type === 'static-text') return <div key={i}>{o.value ?? o.label}</div>
      const choices = o.choices ?? []
      return <label key={i} style={{ display: 'grid', gap: 4 }} title={o.tooltip}>
        {o.label ?? o.id}
        {o.type === 'checkbox' ? <input type="checkbox" checked={value === true} onChange={e => set(o.id, e.target.checked)} />
          : o.type === 'number' ? <input style={field} type="number" value={typeof value === 'number' ? value : ''} min={o.min} max={o.max} step={o.step ?? 'any'} onChange={e => set(o.id, e.target.value === '' ? null : Number(e.target.value))} />
          : o.type === 'dropdown' ? <><select style={field} value={String(choices.findIndex(c => c.id === value))} onChange={e => { const choice = choices[Number(e.target.value)]; if (choice) set(o.id, choice.id) }}>
              <option value="-1">Select…</option>{choices.map((c, index) => <option key={index} value={index}>{c.label}</option>)}
            </select>{o.allowCustom && <input style={field} value={String(value ?? '')} onChange={e => set(o.id, e.target.value)} />}</>
          : o.type === 'multidropdown' ? <select style={field} multiple value={choices.flatMap((c, index) => Array.isArray(value) && value.includes(c.id) ? [String(index)] : [])} onChange={e => set(o.id, Array.from(e.target.selectedOptions).map(option => choices[Number(option.value)].id))}>{choices.map((c, index) => <option key={index} value={index}>{c.label}</option>)}</select>
          : o.type === 'textinput' || o.type === 'secret-text' || o.type === 'internal:custom_variable' ? o.multiline ? <textarea style={field} value={String(value ?? '')} onChange={e => set(o.id, e.target.value)} /> : <input style={field} type={o.type === 'secret-text' ? 'password' : 'text'} value={String(value ?? '')} onChange={e => set(o.id, e.target.value)} />
          : <span style={{ color: '#f4bc73' }}>Unsupported field type: {o.type}</span>}
        {o.tooltip && <small>{o.tooltip}</small>}
      </label>
    })}
    {onConfirm && <button disabled={!supported || !valid} onClick={() => onConfirm(values)} style={{ ...field, background: '#235eaa' }}>Add action button</button>}
    {onConfirm && !supported && <small>One or more parameter types require further support before this action can be added.</small>}
    <details><summary>Configured parameters</summary><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(Object.fromEntries(Object.entries(values).filter(([key]) => !options.some(o => o.id === key && o.type === 'secret-text'))), null, 2)}</pre></details>
  </section>
}
