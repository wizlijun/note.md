import type { SettingsTab } from '../plugins/settings-registry'
import type { PluginManifest } from '../plugins/types'

// Stub manifest supplies localization data to the render-time helpers
// (pluginTabLabel / pluginFieldLabel / pluginOptionLabel / pluginFieldHint)
// without requiring a real plugin binary.
// Storage keys remain share.* — existing Cloudflare Worker settings
// (share.baseUrl / share.apiKey) require zero migration.
const STUB: PluginManifest = {
  id: 'share', name: 'Share', version: 'core', binary: '', host_capabilities: [],
  settings: {
    tab_label: 'Share',
    schema: [
      {
        key: 'share.provider',
        type: 'select',
        label: 'Share Service',
        options: ['cloudflare', 'workbuddy'],
        default: 'cloudflare',
      },
      {
        key: 'share.baseUrl',
        type: 'string',
        label: 'Service Base URL',
        default: 'https://mdeditor-share.your-account.workers.dev',
        placeholder: 'https://share.example.com',
        visibleWhen: { key: 'share.provider', equals: 'cloudflare' },
      },
      {
        key: 'share.apiKey',
        type: 'secret',
        label: 'API Key',
        visibleWhen: { key: 'share.provider', equals: 'cloudflare' },
      },
      {
        key: 'share.workbuddyBaseUrl',
        type: 'string',
        label: 'WorkBuddy Service URL',
        placeholder: 'https://share.yourdomain.com',
        hint: 'Enter the root URL of your WorkBuddy share service (bind an ICP-licensed custom domain for direct WeChat viewing).',
        visibleWhen: { key: 'share.provider', equals: 'workbuddy' },
      },
      {
        key: 'share.workbuddyApiKey',
        type: 'secret',
        label: 'WorkBuddy API Key',
        hint: 'Generated on your WorkBuddy share service /console/setup page.',
        visibleWhen: { key: 'share.provider', equals: 'workbuddy' },
      },
      { key: 'share.defaultExpiry', type: 'select', label: 'Default expiry', options: ['never', '7d', '30d', '90d'], default: 'never' },
      { key: 'share.slugRandomSuffix', type: 'boolean', label: 'Append 3-char random suffix to URL (recommended)', default: true },
      { key: 'share.useCurrentTheme', type: 'boolean', label: 'Use current theme (use default theme when unchecked)', default: true },
    ],
  },
  i18n: {
    en: {
      'settings.options': {
        'share.provider': {
          cloudflare: 'Cloudflare Worker (Default)',
          workbuddy: 'WorkBuddy Share Service (WeChat Direct)',
        },
      },
    },
    zh: {
      'settings.tab_label': '分享',
      'settings.fields': {
        'share.provider': '分享服务',
        'share.baseUrl': '服务基础 URL',
        'share.apiKey': 'API Key',
        'share.workbuddyBaseUrl': 'WorkBuddy 服务地址',
        'share.workbuddyApiKey': 'WorkBuddy API Key',
        'share.defaultExpiry': '默认有效期',
        'share.slugRandomSuffix': '在 URL 后追加 3 位随机后缀（推荐）',
        'share.useCurrentTheme': '使用当前主题（取消后使用默认主题）',
      },
      'settings.options': {
        'share.provider': {
          cloudflare: 'Cloudflare Worker（默认）',
          workbuddy: 'WorkBuddy 分享服务（微信直访）',
        },
      },
      'settings.hints': {
        'share.workbuddyBaseUrl': '填写部署在 WorkBuddy 的分享服务根域名（微信内直接访问需绑定已备案的自定义 HTTPS 域名）。',
        'share.workbuddyApiKey': '在 WorkBuddy 分享服务的 /console/setup 页面初始化后获取。',
      },
    },
    ja: {
      'settings.tab_label': '共有',
      'settings.fields': {
        'share.provider': '共有サービス',
        'share.baseUrl': 'サービスのベース URL',
        'share.apiKey': 'API Key',
        'share.workbuddyBaseUrl': 'WorkBuddy サービス URL',
        'share.workbuddyApiKey': 'WorkBuddy API Key',
        'share.defaultExpiry': '既定の有効期限',
        'share.slugRandomSuffix': 'URL に 3 文字のランダムな接尾辞を追加（推奨）',
        'share.useCurrentTheme': '現在のテーマを使用（オフの場合は既定のテーマ）',
      },
      'settings.options': {
        'share.provider': {
          cloudflare: 'Cloudflare Worker（既定）',
          workbuddy: 'WorkBuddy 共有サービス（WeChat 直接閲覧）',
        },
      },
      'settings.hints': {
        'share.workbuddyBaseUrl': 'WorkBuddy 共有サービスのルート URL を入力してください（WeChat 直接閲覧には独自 HTTPS ドメインが必要です）。',
        'share.workbuddyApiKey': 'WorkBuddy 共有サービスの /console/setup ページで生成した API Key を入力してください。',
      },
    },
    de: {
      'settings.tab_label': 'Teilen',
      'settings.fields': {
        'share.provider': 'Freigabedienst',
        'share.baseUrl': 'Dienst-Basis-URL',
        'share.apiKey': 'API-Schlüssel',
        'share.workbuddyBaseUrl': 'WorkBuddy-Dienst-URL',
        'share.workbuddyApiKey': 'WorkBuddy-API-Schlüssel',
        'share.defaultExpiry': 'Standardablauf',
        'share.slugRandomSuffix': '3-stelliges Zufallssuffix an URL anhängen (empfohlen)',
        'share.useCurrentTheme': 'Aktuelles Theme verwenden (sonst Standard-Theme)',
      },
      'settings.options': {
        'share.provider': {
          cloudflare: 'Cloudflare Worker (Standard)',
          workbuddy: 'WorkBuddy-Freigabedienst (WeChat-Direktzugriff)',
        },
      },
      'settings.hints': {
        'share.workbuddyBaseUrl': 'Stamm-URL Ihres WorkBuddy-Freigabedienstes eingeben (für direkten WeChat-Zugriff ist eine eigene HTTPS-Domain erforderlich).',
        'share.workbuddyApiKey': 'Auf der Seite /console/setup Ihres WorkBuddy-Freigabedienstes erzeugt.',
      },
    },
  },
}

export function coreShareSettingsTab(): SettingsTab {
  return { pluginId: 'share', label: STUB.settings!.tab_label, schema: STUB.settings!.schema, manifest: STUB }
}
