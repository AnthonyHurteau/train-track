import { defineConfig } from 'vitest/config'

// A stack's synth runs several seconds on a CI runner (the first in a file loads aws-cdk-lib): past vitest's 5 s.
export default defineConfig({
  test: { testTimeout: 30_000 },
})
