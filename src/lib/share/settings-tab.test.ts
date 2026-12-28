import { describe, it, expect } from 'vitest'
import { coreShareSettingsTab } from './settings-tab'

describe('coreShareSettingsTab', () => {
  it('exposes cloudflare + workbuddy providers while preserving existing settings keys', () => {
    const tab = coreShareSettingsTab()
    expect(tab.pluginId).toBe('share')
    const keys = tab.schema.map((f) => f.key)
    expect(keys).toEqual([
      'share.provider',
      'share.baseUrl',
      'share.apiKey',
      'share.workbuddyBaseUrl',
      'share.workbuddyApiKey',
      'share.defaultExpiry',
      'share.slugRandomSuffix',
      'share.useCurrentTheme',
    ])
    const byKey = Object.fromEntries(tab.schema.map((f) => [f.key, f]))
    expect(byKey['share.provider']).toMatchObject({
      type: 'select',
      options: ['cloudflare', 'workbuddy'],
      default: 'cloudflare',
    })
    expect(byKey['share.baseUrl'].visibleWhen).toEqual({ key: 'share.provider', equals: 'cloudflare' })
    expect(byKey['share.apiKey'].visibleWhen).toEqual({ key: 'share.provider', equals: 'cloudflare' })
    expect(byKey['share.workbuddyBaseUrl'].visibleWhen).toEqual({ key: 'share.provider', equals: 'workbuddy' })
    expect(byKey['share.workbuddyApiKey'].visibleWhen).toEqual({ key: 'share.provider', equals: 'workbuddy' })
    expect(byKey['share.defaultExpiry']).toMatchObject({ type: 'select', options: ['never', '7d', '30d', '90d'], default: 'never' })
    expect(byKey['share.useCurrentTheme']).toMatchObject({ type: 'boolean', default: true })
    expect(tab.manifest.i18n?.zh?.['settings.fields']?.['share.useCurrentTheme']).toContain('使用当前主题')
    expect(tab.manifest.i18n?.zh?.['settings.options']?.['share.provider']?.workbuddy).toContain('WorkBuddy')
    expect(tab.manifest.i18n?.zh?.['settings.hints']?.['share.workbuddyBaseUrl']).toContain('WorkBuddy')
    expect(tab.manifest.i18n?.zh?.['settings.tab_label']).toBe('分享')
  })
})
