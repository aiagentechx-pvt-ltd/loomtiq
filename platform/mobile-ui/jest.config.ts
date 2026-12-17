const config = {
  preset: 'jest-expo',
  testMatch: ['<rootDir>/src/**/*.spec.{ts,tsx}'],
  moduleNameMapper: {
    '^@loomtiq/i18n$': '<rootDir>/../i18n/src/index.ts',
    '^@loomtiq/tokens$': '<rootDir>/../tokens/src/index.ts',
  },
};

export default config;
