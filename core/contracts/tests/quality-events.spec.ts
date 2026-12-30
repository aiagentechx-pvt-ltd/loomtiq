import { describe, expect, it } from 'vitest';
import {
  dispositionPostedEventSchema,
  lotResultRecordedEventSchema,
  qualityEventNames,
} from '../src';

const id = '0199b2a0-7c31-7abc-8def-000000000010';

const lot = {
  eventId: id,
  occurredAt: '2026-12-30T09:00:00.000Z',
  branchId: id,
  requestId: id,
  firstRequestId: id,
  isReinspection: false,
  requestKind: 'incoming',
  supplierId: id,
  itemId: id,
  itemClass: 'raw_material',
  businessDate: '2026-12-30',
};
const lotResult = { ...lot, verdict: 'pass', headline: { code: 'defect_score', value: '12.6' } };
const decision = {
  ...lot,
  dispositionId: id,
  hasLotResult: true,
  action: 'partial_release',
  parts: [
    { action: 'release', quantity: { value: '100.5', unit: 'MTR' } },
    { action: 'reject', quantity: { value: '20', unit: 'MTR' } },
  ],
};

const schemas = [
  { name: 'a lot result', schema: lotResultRecordedEventSchema, event: lotResult },
  { name: 'a decision', schema: dispositionPostedEventSchema, event: decision },
];

describe('quality events', () => {
  it('#1793 TC1 describes a lot result', () => {
    expect(lotResultRecordedEventSchema.parse(lotResult)).toEqual(lotResult);
    expect(qualityEventNames.lotResultRecorded).toBe('quality.lot_result_recorded.v1');
  });

  it('#1793 TC1 a lot without a class, a supplier or a headline measure has null', () => {
    const bare = { ...lotResult, itemClass: null, supplierId: null, headline: null };
    expect(lotResultRecordedEventSchema.parse(bare)).toEqual(bare);
  });

  it('#1793 TC1 takes a headline measure below zero', () => {
    const below = { ...lotResult, headline: { code: 'defect_score', value: '-0.3' } };
    expect(lotResultRecordedEventSchema.safeParse(below).success).toBe(true);
  });

  it('#1793 TC1 refuses a headline measure that is a number', () => {
    const wrong = { ...lotResult, headline: { code: 'defect_score', value: 12.6 } };
    expect(lotResultRecordedEventSchema.safeParse(wrong).success).toBe(false);
  });

  it('#1793 TC2 describes a decision', () => {
    expect(dispositionPostedEventSchema.parse(decision)).toEqual(decision);
    expect(qualityEventNames.dispositionPosted).toBe('quality.disposition_posted.v1');
  });

  it.each([
    ['no part', { parts: [] }],
    ['a part without its unit', { parts: [{ action: 'reject', quantity: { value: '20' } }] }],
    ['an unknown action', { action: 'return' }],
  ])('#1793 TC2 refuses a decision with %s', (_name, change) => {
    expect(dispositionPostedEventSchema.safeParse({ ...decision, ...change }).success).toBe(false);
  });

  it.each(schemas)('#1793 TC3 $name needs an event id', ({ schema, event }) => {
    expect(schema.safeParse({ ...event, eventId: undefined }).success).toBe(false);
  });

  it.each(schemas)('#1793 $name names no person and carries no note', ({ schema }) => {
    expect(Object.keys(schema.shape).join()).not.toMatch(/name|person|user|note|reason/i);
  });
});
