import { describe, expect, it } from 'vitest';
import { newCommandId } from './command-id';

const timestampBits = 48;
const hexDigitsPerBit = 4;

describe('command id', () => {
  it('#182 TC1 is a version 7 UUID whose first 48 bits are the timestamp', () => {
    const timestampMs = Date.UTC(2026, 11, 7, 9, 30, 15, 123);

    const commandId = newCommandId(timestampMs);

    expect(commandId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const timestampHex = commandId.replaceAll('-', '').slice(0, timestampBits / hexDigitsPerBit);
    expect(parseInt(timestampHex, 16)).toBe(timestampMs);
  });
});
