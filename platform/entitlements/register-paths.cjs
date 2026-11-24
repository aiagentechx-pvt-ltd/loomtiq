/**
 * Node does not read the TypeScript paths for `@loomtiq/*`. This preload points each
 * specifier at its compiled library. `pnpm nx run platform-entitlements:apply-entitlement`
 * builds them first.
 */
/* eslint-disable @typescript-eslint/no-require-imports */
const Module = require('module');
const path = require('path');

const targets = {
  '@loomtiq/audit': '../audit/dist/src/index.js',
  '@loomtiq/auth': '../auth/dist/index.js',
  '@loomtiq/db': '../db/dist/index.js',
  '@loomtiq/tenancy': '../tenancy/dist/index.js',
  '@loomtiq/write': '../write/dist/index.js',
};

const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  const target = targets[request];
  if (target) {
    return path.join(__dirname, target);
  }
  return resolveFilename.call(this, request, parent, isMain, options);
};
