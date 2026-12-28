// Nx loads a local .env file, whose NODE_ENV=development would make React Native run its animations.
process.env['NODE_ENV'] = 'test';

const config = {
  preset: 'jest-expo',
  // The first test of a cold run pays for transforming React Native and Expo.
  testTimeout: 30_000,
  testMatch: ['<rootDir>/src/**/*.spec.{ts,tsx}'],
  moduleNameMapper: {
    '^@loomtiq/contracts$': '<rootDir>/../../../../core/contracts/src/index.ts',
    '^@loomtiq/decimal$': '<rootDir>/../../../../platform/decimal/src/index.ts',
    '^@loomtiq/i18n$': '<rootDir>/../../../../platform/i18n/src/index.ts',
    '^@loomtiq/tokens$': '<rootDir>/../../../../platform/tokens/src/index.ts',
    '^@loomtiq/mobile-kit$': '<rootDir>/../../../../platform/mobile-kit/src/index.ts',
    '^@loomtiq/mobile-kit/device$': '<rootDir>/../../../../platform/mobile-kit/src/device/index.ts',
    '^@loomtiq/mobile-ui$': '<rootDir>/../../../../platform/mobile-ui/src/index.ts',
  },
};

export default config;
