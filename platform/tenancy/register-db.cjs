/**
 * Node does not read the TypeScript path for `@loomtiq/db`. This preload points
 * that specifier at the compiled library. `pnpm db:rls:check` builds platform-db first.
 */
/* eslint-disable @typescript-eslint/no-require-imports */
const Module = require('module');
const path = require('path');

const target = path.join(__dirname, '../db/dist/index.js');
const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request === '@loomtiq/db') {
    return target;
  }
  return resolveFilename.call(this, request, parent, isMain, options);
};
