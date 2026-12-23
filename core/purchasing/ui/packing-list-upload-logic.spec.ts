import { describe, expect, it } from 'vitest';
import {
  canImport,
  canImportInPlace,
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

  it.each([
    { file: packingListSampleFiles.clean, voidedDocument: 'PL-100', imports: true },
    { file: packingListSampleFiles.clean, voidedDocument: 'PL-200', imports: false },
    { file: packingListSampleFiles.liveReceipt, voidedDocument: 'PL-100', imports: false },
    { file: packingListSampleFiles.bad, voidedDocument: 'PL-100', imports: false },
    { file: 'unreadable.csv', voidedDocument: 'PL-100', imports: false },
  ])(
    'PUR-T10g TC2 imports $file in place of the receipt of $voidedDocument: $imports',
    ({ file, voidedDocument, imports }) => {
      expect(canImportInPlace(packingListSamplePreview(file), voidedDocument)).toBe(imports);
    },
  );
});
