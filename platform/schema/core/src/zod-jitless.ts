const globalConfig = globalThis as { __zod_globalConfig?: { jitless?: boolean } }

/**
 * Set before zod loads. Zod reads this object while it initialises, and a strict
 * CSP reports the probe that runs when the flag is absent.
 */
globalConfig.__zod_globalConfig = { ...globalConfig.__zod_globalConfig, jitless: true }

export const zodJitlessReady = globalConfig.__zod_globalConfig.jitless === true
