import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['pet/**/*.test.ts', 'pet/**/*.test.tsx', 'test/**/*.test.ts', 'test/**/*.test.tsx']
  }
})
