import { describe, expect, it, vi } from 'vitest'
import { matchesTrigger, runModuleAction, triggerName, type CompanionRpc } from './moduleActions'
const binding = { hostId: 'host', connectionId: 'atem', definitionId: 'input', options: { input: 2 } }
const config = { type: 'trigger', options: { name: triggerName(binding), enabled: false }, events: [], condition: [], localVariables: [], actions: [{ type: 'action', connectionId: 'atem', definitionId: 'input', options: { input: { isExpression: false, value: 2 } } }] }

describe('managed Companion actions', () => {
  it('reuses a verified trigger without creating a button', async () => {
    const rpc = vi.fn<CompanionRpc>().mockResolvedValueOnce({ type: 'init', triggers: { 'trigger:existing': { name: triggerName(binding) } } }).mockResolvedValueOnce({ type: 'init', config }).mockResolvedValueOnce(false)
    await runModuleAction(rpc, binding)
    expect(rpc).toHaveBeenCalledTimes(3)
    expect(rpc).toHaveBeenLastCalledWith('mutation', 'controls.triggers.testActions', { controlId: 'trigger:existing' })
  })
  it('rejects modified or automatically enabled triggers', () => {
    expect(matchesTrigger(config, binding)).toBe(true)
    expect(matchesTrigger({ ...config, options: { ...config.options, enabled: true } }, binding)).toBe(false)
    expect(matchesTrigger({ ...config, events: [{}] }, binding)).toBe(false)
    expect(matchesTrigger(config, { ...binding, options: { input: 4 } })).toBe(false)
    expect(matchesTrigger({ ...config, actions: [{ ...config.actions[0], options: { ...config.actions[0].options, extra: { isExpression: false, value: true } } }] }, binding)).toBe(false)
    expect(matchesTrigger({ ...config, actions: [{ ...config.actions[0], storeResult: { type: 'custom-variable' } }] }, binding)).toBe(false)
  })
  it('creates, configures, verifies and dispatches a new native trigger', async () => {
    const rpc = vi.fn<CompanionRpc>().mockResolvedValueOnce({ type: 'init', triggers: {} })
      .mockResolvedValueOnce('trigger:new').mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValueOnce(true)
      .mockResolvedValueOnce('entity').mockResolvedValueOnce(true).mockResolvedValueOnce({ type: 'init', config }).mockResolvedValueOnce(false)
    await runModuleAction(rpc, binding)
    expect(rpc).toHaveBeenCalledWith('mutation', 'controls.entities.setOption', { controlId: 'trigger:new', entityLocation: 'trigger_actions', entityId: 'entity', key: 'input', value: { isExpression: false, value: 2 } })
    expect(rpc).toHaveBeenLastCalledWith('mutation', 'controls.triggers.testActions', { controlId: 'trigger:new' })
  })
  it('never dispatches if validation or provisioning fails', async () => {
    const rpc = vi.fn<CompanionRpc>().mockResolvedValueOnce({ type: 'init', triggers: {} }).mockResolvedValueOnce('trigger:new').mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    await expect(runModuleAction(rpc, binding)).rejects.toThrow()
    expect(rpc).toHaveBeenLastCalledWith('mutation', 'controls.triggers.delete', { controlId: 'trigger:new' })
    expect(rpc.mock.calls.some(c => c[1] === 'controls.triggers.testActions')).toBe(false)
  })
})
