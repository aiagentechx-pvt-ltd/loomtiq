import { z } from 'zod';

/**
 * Node 24.22.1's ICU lists a few legacy aliases and omits the tzdb names
 * PostgreSQL 16 stores. Each pair is one zone. The stored value is the tzdb name.
 * This is not a catalogue of branch countries.
 */
export const ianaLegacyAliases = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
} as const;

const geographicZone = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)+$/;
const fixedOffset = /^[+-]\d{1,2}(?::?\d{2})?$/;
const namedOffset = /^(?:UTC|GMT)\s*[+-]\d{1,2}(?::\d{2})?$/i;
const fixedPrefix = /^(?:Etc|posix|right)\//;

const offsetMessage = 'Fixed offsets are not accepted. Use an IANA zone such as Asia/Kolkata.';
const etcMessage = 'Etc/* zones are not accepted. Use an IANA zone such as Asia/Dhaka.';
const nameMessage = 'Time zone must be an IANA name such as Asia/Kolkata or Asia/Dhaka.';

const modernAliasTargets = new Set<string>(Object.values(ianaLegacyAliases));

let supportedZones: ReadonlySet<string> | undefined;

/** ICU zone ids shipped with this Node. Cached for the process. */
export function supportedIanaTimeZones(): ReadonlySet<string> {
  if (!supportedZones) {
    supportedZones = new Set(Intl.supportedValuesOf('timeZone'));
  }
  return supportedZones;
}

function resolvesToSupportedZone(zone: string): boolean {
  try {
    const resolved = new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions()
      .timeZone;
    return supportedIanaTimeZones().has(zone) || supportedIanaTimeZones().has(resolved);
  } catch {
    return false;
  }
}

/**
 * IANA zone for a branch, or null when the value is a fixed offset, an Etc/*
 * zone, or not a zone this runtime can apply. A known ICU legacy alias is
 * rewritten to the tzdb spelling PostgreSQL stores.
 */
export function canonicalIanaTimeZone(input: string): string | null {
  const zone = input.trim();
  if (zone.length === 0 || fixedOffset.test(zone) || namedOffset.test(zone)) {
    return null;
  }
  if (fixedPrefix.test(zone) || !geographicZone.test(zone)) {
    return null;
  }
  const modern = ianaLegacyAliases[zone as keyof typeof ianaLegacyAliases] ?? zone;
  if (fixedPrefix.test(modern) || !geographicZone.test(modern)) {
    return null;
  }
  const listed = supportedIanaTimeZones().has(modern);
  const modernTarget = modernAliasTargets.has(modern);
  if (!listed && !modernTarget) {
    return null;
  }
  if (!resolvesToSupportedZone(modern)) {
    return null;
  }
  return modern;
}

export function ianaTimeZoneMessage(input: string): string {
  const zone = input.trim();
  if (fixedOffset.test(zone) || namedOffset.test(zone)) {
    return offsetMessage;
  }
  if (fixedPrefix.test(zone)) {
    return etcMessage;
  }
  return nameMessage;
}

/**
 * Shared branch time zone. Membership is `Intl.supportedValuesOf('timeZone')`
 * plus `Intl.DateTimeFormat`, not Temporal and not a hand-kept copy of the
 * IANA database. Etc/* and fixed offsets are rejected even when the runtime
 * can apply them.
 */
export const ianaTimeZoneSchema = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const zone = canonicalIanaTimeZone(value);
    if (!zone) {
      ctx.addIssue(ianaTimeZoneMessage(value));
      return z.NEVER;
    }
    return zone;
  });

export type IanaTimeZone = z.output<typeof ianaTimeZoneSchema>;
