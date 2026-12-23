import { useRef, useState } from 'react';
import {
  packingListErrors,
  purchasingCommandErrors,
  type PackingListCommitResult,
  type PackingListPreview,
} from '@loomtiq/contracts';
import { downloadFile, type SelectOption } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import {
  canImport,
  canPreview,
  emptyPackingListDraft,
  fileFormatOf,
  packingListRequestOf,
} from './packing-list-upload-logic';
import { purchasingErrorText } from './purchasing-error-messages';
import type { PackingListCommitRequest, PurchasingPackingListApi } from './purchasing-read-api';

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

type ImportAnswer =
  | { kind: 'imported'; result: PackingListCommitResult }
  | { kind: 'refused'; refusal: { code: string; message: string } }
  | { kind: 'unknown' };

/** Sends the previewed file. A lost answer is 'unknown': sending the same id again is safe. */
async function commitPreview(args: {
  api: PurchasingPackingListApi;
  request: PackingListCommitRequest;
}): Promise<ImportAnswer> {
  try {
    const outcome = await args.api.commitPackingList(args.request);
    return outcome.ok
      ? { kind: 'imported', result: outcome.result }
      : { kind: 'refused', refusal: outcome.failure };
  } catch {
    return { kind: 'unknown' };
  }
}

function useUploadState(suppliers: readonly SelectOption<string>[], fixedSupplierId?: string) {
  const [draft, setDraft] = useState<PackingListDraft>(() =>
    emptyPackingListDraft(fixedSupplierId ?? suppliers[0]?.value ?? ''),
  );
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PackingListPreview | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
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
    notice,
    setNotice,
    previewing,
    setPreviewing,
    importBusy,
    setImportBusy,
    mappingBusy,
    setMappingBusy,
    draftRef,
    fileRef,
    previewGeneration,
  };
}

type UploadState = ReturnType<typeof useUploadState>;

/** Previews a file. Only the newest preview shows, and only it is returned. */
function usePreview(api: PurchasingPackingListApi, state: UploadState) {
  const t = useMessages();
  return async function previewFile(
    draft: PackingListDraft,
    file: File,
  ): Promise<PackingListPreview | null> {
    state.previewGeneration.current += 1;
    const generation = state.previewGeneration.current;
    state.setNotice(null);
    if (!canPreview(draft, file)) {
      state.setPreviewing(false);
      state.setPreview(null);
      state.setFailure(null);
      return null;
    }
    state.setPreviewing(true);
    const answer = await runPreview(api, draft, file).catch(() => ({
      preview: null,
      failure: t('purchasing.packingListUpload.noAnswer'),
    }));
    if (generation !== state.previewGeneration.current) return null;
    state.setPreviewing(false);
    state.setPreview(answer.preview);
    state.setFailure(answer.failure);
    return answer.preview;
  };
}

/** Refusals that say the document's receipt changed since the preview, so it is read again. */
const staleDocumentCodes: ReadonlySet<string> = new Set([
  packingListErrors.documentInUse.code,
  purchasingCommandErrors.idempotencyConflict.code,
  purchasingCommandErrors.expectedReceiptVoided.code,
]);

function useImport(
  props: PackingListUploadOptions,
  state: UploadState,
  previewFile: ReturnType<typeof usePreview>,
) {
  const t = useMessages();

  /** Imports the file as previewed, or says why not. */
  async function importAs(preview: PackingListPreview, file: File): Promise<ImportAnswer['kind']> {
    const format = fileFormatOf(file.name);
    if (format === null || preview.commandId === null) return 'refused';
    const draft = state.draftRef.current;
    const request = { ...packingListRequestOf(draft, format), commandId: preview.commandId };
    const answer = await commitPreview({ api: props.api, request: { request, file } });
    if (answer.kind === 'imported') {
      props.onImported(answer.result);
      props.onClose();
    } else if (answer.kind === 'unknown') {
      state.setFailure(t('purchasing.packingListUpload.importUnknown'));
    } else {
      if (staleDocumentCodes.has(answer.refusal.code)) await previewFile(draft, file);
      state.setFailure(purchasingErrorText(answer.refusal, t));
    }
    return answer.kind;
  }

  async function whileBusy(work: (file: File) => Promise<void>) {
    const file = state.fileRef.current;
    if (file === null) return;
    state.setImportBusy(true);
    await work(file);
    state.setImportBusy(false);
  }

  return {
    importPreview: () =>
      whileBusy(async (file) => {
        if (state.preview !== null) await importAs(state.preview, file);
      }),
    /** The receipt the file corrects is voided: imports the file if it still previews cleanly. */
    importInPlaceOf: (receipt: string) =>
      whileBusy(async (file) => {
        const documentNumber = state.preview?.supplierDocumentNumber;
        const fresh = await previewFile(state.draftRef.current, file);
        const isReady =
          fresh !== null &&
          canImport(fresh) &&
          fresh.liveReceipt === null &&
          fresh.supplierDocumentNumber === documentNumber;
        const outcome = isReady ? await importAs(fresh, file) : 'refused';
        if (outcome === 'refused') {
          state.setNotice(t('purchasing.packingListReplace.notImported', { receipt }));
        }
      }),
    /** The answer to the void was lost: the new preview shows whether the receipt is still live. */
    previewAfterUnknownVoid: (receipt: string) =>
      whileBusy(async (file) => {
        await previewFile(state.draftRef.current, file);
        state.setNotice(t('purchasing.packingListReplace.voidUnknown', { receipt }));
      }),
  };
}

/** The draft, file and preview of the upload dialog, and what its buttons do. */
export function usePackingListUpload(props: PackingListUploadOptions) {
  const state = useUploadState(props.suppliers, props.fixedSupplierId);
  const previewFile = usePreview(props.api, state);
  const imports = useImport(props, state, previewFile);

  return {
    ...state,
    ...imports,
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
    changeDraft(next: PackingListDraft) {
      state.setDraft(next);
      if (state.fileRef.current !== null) void previewFile(next, state.fileRef.current);
    },
    chooseFile(next: File | null) {
      state.setFile(next);
      if (next !== null) {
        void previewFile(state.draftRef.current, next);
        return;
      }
      state.previewGeneration.current += 1;
      state.setPreviewing(false);
      state.setPreview(null);
      state.setFailure(null);
      state.setNotice(null);
    },
  };
}
