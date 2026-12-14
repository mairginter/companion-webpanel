import { WebSocket } from 'ws'

export interface ModuleItem { id: string; label: string; description?: string; options?: Record<string, unknown>[] }
export interface ModuleConnection { id: string; label: string; moduleId: string; enabled: boolean }
type Definitions = Record<string, Record<string, { label?: string; name?: string; description?: string; options?: Record<string, unknown>[] }>>
export interface ModuleCatalog {
  connections: ModuleConnection[]
  variables: Record<string, ModuleItem[]>
  actions: Record<string, ModuleItem[]>
  feedbacks: Record<string, ModuleItem[]>
}
const procedures = ['variables.definitions.watch', 'instances.definitions.actions', 'instances.definitions.feedbacks'] as const

export function normalizeDefinitions(definitions: Definitions): Record<string, ModuleItem[]> {
  return Object.fromEntries(Object.entries(definitions).map(([key, items]) => [key,
    Object.entries(items).map(([id, item]) => ({
      id, label: item.label ?? item.description ?? item.name ?? id, description: item.description,
      ...(Array.isArray(item.options) ? { options: item.options } : {}),
    })).sort((a, b) => a.label.localeCompare(b.label))]))
}

/** Companion 5.1's admin UI subscriptions; internal API, deliberately read-only. */
export function readDefinitions(host: string, port: number): Promise<Pick<ModuleCatalog, 'variables' | 'actions' | 'feedbacks'>> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://${host}:${port}/trpc`)
    const results: Record<number, Definitions> = {}
    let settled = false
    const timer = setTimeout(() => finish(new Error('Companion catalogue timed out')), 4000)
    function finish(error?: Error) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      ws.terminate()
      if (error) reject(error)
      else resolve({ variables: normalizeDefinitions(results[1]), actions: normalizeDefinitions(results[2]), feedbacks: normalizeDefinitions(results[3]) })
    }
    ws.on('open', () => procedures.forEach((path, index) => ws.send(JSON.stringify({ id: index + 1, method: 'subscription', params: { path } }))))
    ws.on('message', raw => {
      try {
        const parsed = JSON.parse(raw.toString())
        for (const message of Array.isArray(parsed) ? parsed : [parsed]) {
          if (message.error) { finish(new Error('Companion catalogue subscription failed')); return }
          const data = message.result?.data
          if (data?.type !== 'init' || ![1, 2, 3].includes(message.id)) continue
          results[message.id] = data.variables ?? data.definitions ?? {}
        }
        if (Object.keys(results).length === 3) finish()
      } catch { finish(new Error('Invalid Companion catalogue response')) }
    })
    ws.on('error', error => finish(error))
    ws.on('close', () => finish(new Error('Companion catalogue disconnected')))
  })
}

export async function readModuleCatalog(host: string, port: number): Promise<ModuleCatalog> {
  const [response, definitions] = await Promise.all([
    fetch(`http://${host}:${port}/api/connections`, { signal: AbortSignal.timeout(4000), redirect: 'error' }),
    readDefinitions(host, port),
  ])
  if (!response.ok) throw new Error('Companion connection list unavailable')
  const connections = await response.json() as ModuleConnection[]
  return { connections: connections.map(({ id, label, moduleId, enabled }) => ({ id, label, moduleId, enabled })), ...definitions }
}

export async function readModuleValue(host: string, port: number, label: string, name: string): Promise<string> {
  if ([label, name].some(s => !s || s === '.' || s === '..')) throw new Error('Invalid variable')
  const route = label === 'custom' ? `/api/custom-variable/${encodeURIComponent(name)}/value`
    : `/api/variable/${encodeURIComponent(label)}/${encodeURIComponent(name)}/value`
  const response = await fetch(`http://${host}:${port}${route}`, { signal: AbortSignal.timeout(1500), redirect: 'error' })
  if (!response.ok) throw new Error('Variable unavailable')
  return response.text()
}
