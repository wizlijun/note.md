import { bindings, defineConfig } from 'cf/config'

export default defineConfig(({ isPreview }) => ({
  accountId: '9aec351745dbb8adf336b98a0f473761',
  worker: {
    name: 'notemd-plugins',
    compatibilityDate: '2026-05-01',
    compatibilityFlags: ['nodejs_compat'],
    entrypoint: 'src/index.ts',
    domains: ['plugins.notemd.net'],
    env: {
      INDEX: bindings.kv({
        id: 'a9899694de9345ae961c11027815c897',
      }),
      PKGS: bindings.r2({
        name: isPreview ? 'notemd-plugins-preview' : 'notemd-plugins',
      }),
    },
  },
}))
