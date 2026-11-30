import { describe, it, expect } from 'vitest'
import { errorKey } from './errors'

// Exact wording the Rust backend emits (plugins-src/agy-agent/backend/src/).
// Pinning these here means a backend wording change that breaks the mapping
// fails this test instead of silently falling back to raw English.
describe('errorKey', () => {
  it('maps "no vault configured"', () => {
    expect(errorKey('no vault configured')).toBe('err.noVault')
  })

  it('maps a missing Antigravity CLI (discover::NOT_FOUND, generic not found, and NOTEMD_AGY_BIN hints)', () => {
    expect(
      errorKey(
        'agy executable not found — install Antigravity CLI, or point NOTEMD_AGY_BIN at it',
      ),
    ).toBe('err.harnessNotFound')
    expect(errorKey('agy executable not found')).toBe('err.harnessNotFound')
    expect(errorKey('Antigravity CLI not found')).toBe('err.harnessNotFound')
    expect(errorKey('agy not found')).toBe('err.harnessNotFound')
    const multilineHint =
      'Antigravity CLI 没找到。\n' +
      '请先安装 Antigravity CLI (`agy`),\n' +
      '或用环境变量 NOTEMD_AGY_BIN 指定可执行文件。'
    expect(errorKey(multilineHint)).toBe('err.harnessNotFound')
  })

  it('maps a task whose policy will not parse', () => {
    expect(
      errorKey('/v/.notemd/agent-tasks/t/policy.json is not a valid policy: expected value at line 1'),
    ).toBe('err.badPolicy')
  })

  it('maps an unknown task id', () => {
    expect(errorKey("unknown task 'gone-task'")).toBe('err.unknownTask')
  })

  it('maps cancelling a run that already finished', () => {
    expect(errorKey("run 'R1' is not running")).toBe('err.notRunning')
  })

  it('leaves an unrecognized message unmatched', () => {
    expect(errorKey('missing \'task\'')).toBe(null)
    expect(errorKey('some future backend string')).toBe(null)
  })
})
