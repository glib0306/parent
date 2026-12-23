module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  setupFiles: ['<rootDir>/tests/setupEnv.ts'],
  globalSetup: process.argv.some((a) => a.includes('unit')) ? undefined : '<rootDir>/tests/globalSetup.ts',
  globals: { 'ts-jest': { isolatedModules: true } },
  testTimeout: 30000,
};
