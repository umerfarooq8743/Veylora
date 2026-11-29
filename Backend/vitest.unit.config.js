// Fast unit-test config (no MongoDB). Used by mutation testing and quick local runs.
const { defineConfig } = require('vitest/config');

module.exports = defineConfig({
  test: {
    environment: 'node',
    globals: true,
    setupFiles: ['./tests/setup/env.js'],
    include: ['tests/unit/**/*.test.js']
  }
});
