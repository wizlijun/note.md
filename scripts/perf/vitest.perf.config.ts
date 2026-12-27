import { defineConfig } from 'vitest/config'
import { svelte } from '@sveltejs/vite-plugin-svelte'

export default defineConfig({
  plugins: [svelte({ hot: false })],
  resolve: {
    conditions: ['browser'],
  },
  test: {
    include: ['scripts/perf/**/*.bench.ts'],
    environment: 'happy-dom',
    testTimeout: 120_000,
    reporters: ['default'],
  },
})
