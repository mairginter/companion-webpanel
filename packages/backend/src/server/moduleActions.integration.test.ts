import { describe, expect, it } from 'vitest'
import { companionRpc, runModuleAction, triggerName } from './moduleActions'
import { readModuleCatalog, readModuleValue } from './moduleCatalog'

const port = Number(process.env.COMPANION_INTEGRATION_PORT || 0)

describe.skipIf(!port)('Companion 5.1.4 real integration', () => {
  it('discovers module definitions and executes a saved action without a grid button', async () => {
    const rpc = companionRpc('127.0.0.1', port)
    const variable = 'webpanel_ci_' + Date.now()
    const binding = {
      hostId: 'test', connectionId: 'internal', definitionId: 'custom_variable_set_value',
      options: { name: variable, create: true, value: 'webpanel integration passed' },
    }
    try {
      const catalog = await readModuleCatalog('127.0.0.1', port)
      expect(catalog.actions.internal.some(a => a.id === binding.definitionId)).toBe(true)
      expect(catalog.variables.internal.length).toBeGreaterThan(0)
      await runModuleAction(rpc, binding)
      await expect.poll(() => readModuleValue('127.0.0.1', port, 'custom', variable).catch(() => ''), { timeout: 5000 }).toBe('webpanel integration passed')
      await rpc('mutation', 'customVariables.setCurrent', { name: variable, value: 'reset' })
      await runModuleAction(rpc, binding)
      await expect.poll(() => readModuleValue('127.0.0.1', port, 'custom', variable).catch(() => ''), { timeout: 5000 }).toBe('webpanel integration passed')
      const snapshot = await rpc('subscription', 'controls.triggers.watch') as { triggers: Record<string, { name: string; enabled: boolean }> }
      const matches = Object.values(snapshot.triggers).filter(t => t.name === triggerName(binding))
      expect(matches).toHaveLength(1)
      expect(matches[0].enabled).toBe(false)
    } finally {
      const snapshot = await rpc('subscription', 'controls.triggers.watch') as { triggers: Record<string, { name: string }> }
      for (const [controlId, info] of Object.entries(snapshot.triggers)) {
        if (info.name === triggerName(binding)) await rpc('mutation', 'controls.triggers.delete', { controlId })
      }
      await rpc('mutation', 'customVariables.delete', { name: variable })
    }
  }, 90000)
})
