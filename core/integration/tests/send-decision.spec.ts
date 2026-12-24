import { decideSend, type SendingRules } from '../domain/send-decision';
import { transferRecord } from './transfer-record';

const rules: SendingRules = {
  sandbox: false,
  reverses: true,
  unitMappingsVersion: 4,
  decimalsOfUnit: new Map([['h87', 3]]),
};
const due = {
  documentCode: null,
  record: transferRecord(),
  noRecordReason: 'No code.',
  errorClass: null,
  sandbox: null,
  unitMappingsVersion: null,
};
/** Sent to the real system with the mappings in force, and nobody knows whether it arrived. */
const unsure = {
  ...due,
  errorClass: 'unknown_outcome',
  sandbox: false,
  unitMappingsVersion: 4,
} as const;
const realOriginal = { status: 'delivered', sandbox: false } as const;

describe('the decision on a delivery whose turn has come', () => {
  it('#497 TC7 matches the unit of a quantity whatever its case', () => {
    expect(decideSend(due, null, rules)).toEqual({ kind: 'send', sandbox: false });
  });

  it('#497 TC7 names the line alone when the document has no code', () => {
    expect(decideSend(due, null, { ...rules, decimalsOfUnit: new Map([['H87', 0]]) })).toEqual({
      kind: 'stop',
      reason: 'Line 1: 12.500000 H87 has more decimals than the 0 the external system takes.',
      sandbox: false,
    });
  });

  it('#497 TC6 stops the reversal of a real document while the connection is in the sandbox', () => {
    expect(decideSend(due, realOriginal, { ...rules, sandbox: true })).toMatchObject({
      kind: 'stop',
      reason: expect.stringContaining('Switch the sandbox off'),
    });
  });

  it('#497 TC6 stops a reversal when the adapter cannot reverse', () => {
    expect(decideSend(due, realOriginal, { ...rules, reverses: false })).toMatchObject({
      kind: 'stop',
      reason: expect.stringContaining('Reverse it there'),
    });
  });

  it('#497 TC5 sends again after an unknown outcome when nothing about it has changed', () => {
    expect(decideSend(unsure, null, rules)).toEqual({ kind: 'send', sandbox: false });
  });

  it.each([
    ['the sandbox switch', { ...rules, sandbox: true }],
    ['the unit mappings', { ...rules, unitMappingsVersion: 5 }],
    ['the decimals', { ...rules, decimalsOfUnit: new Map([['H87', 0]]) }],
  ])(
    '#497 TC5 only looks up after an unknown outcome when %s changed since',
    (_change, changedRules) => {
      expect(decideSend(unsure, null, changedRules)).toEqual({ kind: 'look_up' });
    },
  );
});
