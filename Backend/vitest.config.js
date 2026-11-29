const { defineConfig } = require('vitest/config');

module.exports = defineConfig({
  test: {
    environment: 'node',
    globals: true,
    setupFiles: ['./tests/setup/env.js'],
    globalSetup: ['./tests/setup/global.js'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    include: ['tests/**/*.test.js'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.js'],
      exclude: ['src/server.js']
    }
  }
});
