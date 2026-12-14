import { createHash } from 'node:crypto'
import { WebSocket } from 'ws'
import type { ModuleActionBinding } from '@cwp/shared'

type Method = 'mutation' | 'subscription'
export type CompanionRpc = (method: Method, path: string, input?: unknown) => Promise<unknown>

/** Companion 5.1.4 admin WebSocket protocol, without a custom transformer. */
export function companionRpc(host: string, port: number): CompanionRpc {
  return (method, path, input) => new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://${host}:${port}/trpc`, { maxPayload: 8 * 1024 * 1024 })
    let settled = false
    const timer = setTimeout(() => finish(new Error('Companion request timed out: ' + path)), 5000)
    function finish(error?: Error, data?: unknown) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      ws.terminate()
      if (error) reject(error)
      else resolve(data)
    }
    ws.on('open', () => ws.send(JSON.stringify({ id: 1, method, params: { path, input } })))
    ws.on('message', raw => {
      try {
        const parsed = JSON.parse(raw.toString())
        for (const message of Array.isArray(parsed) ? parsed : [parsed]) {
          if (message.id !== 1) continue
          if (message.error) { finish(new Error('Companion rejected ' + path)); return }
          if (message.result?.type === 'data') {
            finish(undefined, message.result.data)
            return
          }
        }
      } catch { finish(new Error('Invalid response from Companion')) }
    })
    ws.on('error', error => finish(error))
    ws.on('close', () => finish(new Error('Companion disconnected')))
  })
}

function canonical(binding: ModuleActionBinding): string {
  return JSON.stringify([binding.connectionId, binding.definitionId, Object.entries(binding.options).sort(([a], [b]) => a.localeCompare(b))])
}

export function triggerName(binding: ModuleActionBinding): string {
  return 'WebPanel managed ' + createHash('sha256').update(canonical(binding)).digest('hex').slice(0, 32)
}

export function validateBinding(binding: ModuleActionBinding): boolean {
  if (!binding || typeof binding.hostId !== 'string' || !binding.hostId || typeof binding.connectionId !== 'string' || !binding.connectionId ||
      typeof binding.definitionId !== 'string' || !binding.definitionId || !binding.options ||
      typeof binding.options !== 'object' || Array.isArray(binding.options)) return false
  const scalar = (v: unknown) => typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))
  return Object.entries(binding.options).every(([key, value]) =>
    !['__proto__', 'constructor', 'prototype'].includes(key) &&
    (value === null || scalar(value) || (Array.isArray(value) && value.every(scalar))))
}

interface TriggerConfig {
  type?: string
  options?: { name?: string; enabled?: boolean }
  events?: unknown[]
  condition?: unknown[]
  localVariables?: unknown[]
  actions?: { type?: string; connectionId?: string; definitionId?: string; enabled?: boolean; storeResult?: unknown; options?: Record<string, { isExpression: boolean; value: unknown }> }[]
}

/** Do not execute a trigger that a user has repurposed or enabled. */
export function matchesTrigger(config: TriggerConfig | undefined, binding: ModuleActionBinding): boolean {
  if (!config || config.type !== 'trigger' || config.options?.name !== triggerName(binding) ||
      config.options.enabled !== false || config.events?.length !== 0 || config.condition?.length !== 0 ||
      config.localVariables?.length !== 0 || config.actions?.length !== 1) return false
  const action = config.actions[0]
  return action.type === 'action' && action.connectionId === binding.connectionId &&
    action.definitionId === binding.definitionId && action.enabled !== false && action.storeResult == null &&
    Object.keys(action.options ?? {}).length === Object.keys(binding.options).length &&
    Object.entries(binding.options).every(([key, value]) =>
      action.options?.[key]?.isExpression === false && JSON.stringify(action.options[key].value) === JSON.stringify(value))
}

/** Reuses disabled, event-free native triggers. No page/button creation. */
export async function runModuleAction(rpc: CompanionRpc, binding: ModuleActionBinding): Promise<void> {
  if (!validateBinding(binding)) throw new Error('Invalid module action binding')
  const name = triggerName(binding)
  const snapshot = await rpc('subscription', 'controls.triggers.watch') as { type: string; triggers: Record<string, { name: string }> }
  if (snapshot?.type !== 'init' || !snapshot.triggers) throw new Error('Invalid trigger catalogue')
  const matches = Object.entries(snapshot.triggers).filter(([, info]) => info.name === name)
  if (matches.length > 1) throw new Error('Duplicate managed Companion triggers; resolve manually')
  let controlId = matches[0]?.[0]
  let created = false
  try {
    if (!controlId) {
      const id = await rpc('mutation', 'controls.triggers.create')
      if (typeof id !== 'string' || !id.startsWith('trigger:')) throw new Error('Companion did not create a trigger')
      controlId = id
      created = true
      for (const [key, value] of [['name', name], ['enabled', false], ['notes', 'Managed by WebPanel. No automatic events. Do not edit.']] as const) {
        if (await rpc('mutation', 'controls.setOptionsField', { controlId, key, value }) !== true) throw new Error('Unable to configure trigger')
      }
      const entityId = await rpc('mutation', 'controls.entities.add', {
        controlId, entityLocation: 'trigger_actions', ownerId: null,
        connectionId: binding.connectionId, entityType: 'action', entityDefinition: binding.definitionId,
      })
      if (typeof entityId !== 'string') throw new Error('Companion rejected action')
      for (const [key, value] of Object.entries(binding.options)) {
        if (await rpc('mutation', 'controls.entities.setOption', {
          controlId, entityLocation: 'trigger_actions', entityId, key, value: { isExpression: false, value },
        }) !== true) throw new Error('Unable to configure action parameter ' + key)
      }
    }
    const control = await rpc('subscription', 'controls.watchControl', { controlId }) as { type: string; config?: TriggerConfig }
    if (control?.type !== 'init' || !matchesTrigger(control.config, binding)) throw new Error('Managed trigger was changed or could not be verified')
  } catch (error) {
    if (created && controlId) await rpc('mutation', 'controls.triggers.delete', { controlId }).catch(() => {})
    throw error
  }
  // v5.1.4 testActions returns false even after dispatch. The RPC response is
  // an acknowledgement, not a hardware result. Never automatically retry.
  await rpc('mutation', 'controls.triggers.testActions', { controlId })
}
