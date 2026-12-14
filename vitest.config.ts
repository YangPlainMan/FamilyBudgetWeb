import { defineConfig } from 'vitest/config'

// Keep unit tests independent from the PWA/service-worker build plugins.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts']
  }
})
