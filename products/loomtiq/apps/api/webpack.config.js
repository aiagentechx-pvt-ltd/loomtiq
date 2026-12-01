const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');
const { join } = require('path');

module.exports = {
  output: {
    path: join(__dirname, 'dist'),
    clean: true,
    ...(process.env.NODE_ENV !== 'production' && {
      devtoolModuleFilenameTemplate: '[absolute-resource-path]',
    }),
  },
  plugins: [
    new NxAppWebpackPlugin({
      target: 'node',
      compiler: 'tsc',
      main: './src/main.ts',
      // The deploy-time command that counts existing users and branches against the plan.
      additionalEntryPoints: [
        {
          entryName: 'backfill-plan-allocations',
          entryPath: './src/system/backfill-plan-allocations.ts',
        },
        {
          entryName: 'demo-seed',
          entryPath: './src/demo/seed-cli.ts',
        },
      ],
      tsConfig: './tsconfig.app.json',
      assets: [],
      optimization: false,
      outputHashing: 'none',
      generatePackageJson: false,
      sourceMap: true,
    }),
  ],
};
