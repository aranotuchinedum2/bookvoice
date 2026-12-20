import { defineConfig } from 'vitest/config'

// Separate from vite.config.js so tests do not load the Tailwind build plugin.
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
  },
})
