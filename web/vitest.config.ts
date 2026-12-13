import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: { environment: 'happy-dom', include: process.env.RENDER_OUT ? ['scripts/*.render.ts'] : process.env.AUDIT ? ['scripts/*.audit.ts'] : ['src/**/*.test.ts', 'pwa/**/*.test.ts'], setupFiles: ['src/__tests__/setup.ts'], restoreMocks: true, unstubGlobals: true },
  }),
)
