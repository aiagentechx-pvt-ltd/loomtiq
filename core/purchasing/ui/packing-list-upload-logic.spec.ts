import { describe, expect, it } from 'vitest';
import {
  canImport,
  canPreview,
  emptyPackingListDraft,
  fileFormatOf,
  needsMappingConfirm,
} from './packing-list-upload-logic';
import { packingListSamplePreview, packingListSampleFiles } from './packing-list-sample';

describe('packing list upload logic', () => {
  it('PUR-T10f detects file format and keeps arrival empty until entered', () => {
    const draft = emptyPackingListDraft('0199b2a0-7c31-7abc-8def-030000000000');
    expect(draft.expectedArrivalDate).toBe('');
    expect(fileFormatOf('list.csv')).toBe('csv');
    expect(fileFormatOf('list.xlsx')).toBe('xlsx');
    expect(fileFormatOf('list.txt')).toBeNull();
    expect(canPreview(draft, new File(['x'], 'list.csv'))).toBe(false);
    expect(
      canPreview({ ...draft, expectedArrivalDate: '2026-12-10' }, new File(['x'], 'list.csv')),
    ).toBe(true);
  });

  it('PUR-T10f import needs a clean preview and mapping needs a suggestion', () => {
    const clean = packingListSamplePreview(packingListSampleFiles.clean);
    const bad = packingListSamplePreview(packingListSampleFiles.bad);
    const mapping = packingListSamplePreview(packingListSampleFiles.mappingIncomplete);
    expect(canImport(clean)).toBe(true);
    expect(canImport(bad)).toBe(false);
    expect(needsMappingConfirm(mapping)).toBe(true);
    expect(needsMappingConfirm(clean)).toBe(false);
  });
});
