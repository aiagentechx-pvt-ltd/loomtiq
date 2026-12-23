// Nx loads a local .env file, whose NODE_ENV=development would make React Native run its animations.
process.env['NODE_ENV'] = 'test';

const config = {
  preset: 'jest-expo',
  // The first test in a suite pays for transforming React Native, which takes longer than
  // jest's 5 s default on a busy machine.
  testTimeout: 30000,
  testMatch: ['<rootDir>/src/**/*.spec.{ts,tsx}'],
  moduleNameMapper: {
    '^@loomtiq/i18n$': '<rootDir>/../i18n/src/index.ts',
    '^@loomtiq/tokens$': '<rootDir>/../tokens/src/index.ts',
  },
};

export default config;
