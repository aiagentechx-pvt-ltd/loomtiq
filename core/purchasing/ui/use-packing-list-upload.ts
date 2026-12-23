import { useRef, useState } from 'react';
import type { PackingListCommitResult, PackingListPreview } from '@loomtiq/contracts';
import { downloadFile, type SelectOption } from '@loomtiq/ui/form';
import {
  canPreview,
  emptyPackingListDraft,
  fileFormatOf,
  packingListRequestOf,
} from './packing-list-upload-logic';
import type { PurchasingPackingListApi } from './purchasing-read-api';

export type PackingListDraft = ReturnType<typeof emptyPackingListDraft>;

export interface PackingListUploadOptions {
  api: PurchasingPackingListApi;
  suppliers: readonly SelectOption<string>[];
  /** The one supplier this screen acts for: the picker is hidden and this id is sent. */
  fixedSupplierId?: string;
  onClose: () => void;
  onImported: (result: PackingListCommitResult) => void;
}

async function runPreview(
  api: PurchasingPackingListApi,
  draft: PackingListDraft,
  file: File,
): Promise<{ preview: PackingListPreview | null; failure: string | null }> {
  const format = fileFormatOf(file.name);
  if (format === null) {
    return { preview: null, failure: null };
  }
  const outcome = await api.previewPackingList({
    request: packingListRequestOf(draft, format),
    file,
  });
  if (!outcome.ok) {
    return { preview: null, failure: outcome.failure.message };
  }
  return { preview: outcome.preview, failure: null };
}

async function downloadTemplateBytes(
  api: PurchasingPackingListApi,
  supplierId: string,
): Promise<{ failure: string | null }> {
  if (supplierId === '') return { failure: null };
  const outcome = await api.packingListTemplate({ supplierId });
  if (!outcome.ok) return { failure: outcome.failure.message };
  downloadFile({
    fileName: 'packing-list-template.xlsx',
    blob: new Blob([outcome.bytes]),
  });
  return { failure: null };
}

async function commitPreview(args: {
  api: PurchasingPackingListApi;
  draft: PackingListDraft;
  file: File;
  preview: PackingListPreview;
}): Promise<{ result: PackingListCommitResult } | { failure: string }> {
  if (args.preview.commandId === null) {
    return { failure: 'The preview has no command id.' };
  }
  const format = fileFormatOf(args.file.name);
  if (format === null) return { failure: 'The file format is not supported.' };
  const outcome = await args.api.commitPackingList({
    request: {
      ...packingListRequestOf(args.draft, format),
      commandId: args.preview.commandId,
    },
    file: args.file,
  });
  if (!outcome.ok) return { failure: outcome.failure.message };
  return { result: outcome.result };
}

function useUploadState(suppliers: readonly SelectOption<string>[], fixedSupplierId?: string) {
  const [draft, setDraft] = useState<PackingListDraft>(() =>
    emptyPackingListDraft(fixedSupplierId ?? suppliers[0]?.value ?? ''),
  );
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PackingListPreview | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [mappingBusy, setMappingBusy] = useState(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const fileRef = useRef(file);
  fileRef.current = file;
  const previewGeneration = useRef(0);
  return {
    draft,
    setDraft,
    file,
    setFile,
    preview,
    setPreview,
    failure,
    setFailure,
    importBusy,
    setImportBusy,
    mappingBusy,
    setMappingBusy,
    draftRef,
    fileRef,
    previewGeneration,
  };
}

/** The draft, file and preview of the upload dialog, and what its buttons do. */
export function usePackingListUpload(props: PackingListUploadOptions) {
  const state = useUploadState(props.suppliers, props.fixedSupplierId);

  async function previewFile(nextDraft: PackingListDraft, nextFile: File) {
    if (!canPreview(nextDraft, nextFile)) {
      state.setPreview(null);
      state.setFailure(null);
      return;
    }
    const generation = state.previewGeneration.current + 1;
    state.previewGeneration.current = generation;
    const result = await runPreview(props.api, nextDraft, nextFile);
    if (generation !== state.previewGeneration.current) return;
    state.setPreview(result.preview);
    state.setFailure(result.failure);
  }

  return {
    ...state,
    previewFile,
    async downloadTemplate() {
      const outcome = await downloadTemplateBytes(props.api, state.draft.supplierId);
      if (outcome.failure !== null) state.setFailure(outcome.failure);
    },
    async confirmMapping() {
      if (state.file === null || state.preview?.suggestedMapping == null) return;
      const next = { ...state.draft, mapping: state.preview.suggestedMapping };
      state.setDraft(next);
      state.setMappingBusy(true);
      await previewFile(next, state.file);
      state.setMappingBusy(false);
    },
    async importPreview() {
      if (state.file === null || state.preview === null) return;
      state.setImportBusy(true);
      const outcome = await commitPreview({
        api: props.api,
        draft: state.draft,
        file: state.file,
        preview: state.preview,
      });
      state.setImportBusy(false);
      if ('failure' in outcome) {
        state.setFailure(outcome.failure);
        return;
      }
      props.onImported(outcome.result);
      props.onClose();
    },
    chooseFile(next: File | null) {
      state.setFile(next);
      if (next !== null) void previewFile(state.draftRef.current, next);
      else {
        state.setPreview(null);
        state.setFailure(null);
      }
    },
  };
}
