const config = {
  preset: 'jest-expo',
  testMatch: ['<rootDir>/src/**/*.spec.tsx'],
  moduleNameMapper: {
    '^@loomtiq/i18n$': '<rootDir>/../../../../platform/i18n/src/index.ts',
  },
};

export default config;
