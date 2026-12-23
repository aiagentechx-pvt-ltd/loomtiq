import { useRef, useState } from 'react';
import type { PackingListCommitResult, PackingListPreview } from '@loomtiq/contracts';
import { downloadFile, type SelectOption } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import {
  canImportInPlace,
  canPreview,
  emptyPackingListDraft,
  fileFormatOf,
  packingListRequestOf,
} from './packing-list-upload-logic';
import { commandRefusalText } from './purchasing-error-messages';
import type { PurchasingPackingListApi } from './purchasing-read-api';

export type PackingListDraft = ReturnType<typeof emptyPackingListDraft>;

export interface PackingListUploadOptions {
  api: PurchasingPackingListApi;
  suppliers: readonly SelectOption<string>[];
  /** The one supplier this screen acts for: the picker is hidden and this id is sent. */
  fixedSupplierId?: string;
  onClose: () => void;
  onImported: (result: PackingListCommitResult) => void;
  /** Told when replacing voided a receipt, or may have, and nothing was imported in its place. */
  onReceiptVoided?: () => void;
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
  | { kind: 'refused'; refusal: WriteFailureBody }
  | { kind: 'unknown' };

/** Sends the previewed file. A lost answer is 'unknown': sending the same id again is safe. */
async function commitPreview(args: {
  api: PurchasingPackingListApi;
  draft: PackingListDraft;
  file: File;
  preview: PackingListPreview;
}): Promise<ImportAnswer> {
  const format = fileFormatOf(args.file.name);
  const { commandId } = args.preview;
  if (format === null || commandId === null) {
    throw new Error(`${args.file.name} has no preview that can be imported.`);
  }
  try {
    const request = { ...packingListRequestOf(args.draft, format), commandId };
    const outcome = await args.api.commitPackingList({ request, file: args.file });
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
    file: File | null,
  ): Promise<PackingListPreview | null> {
    state.previewGeneration.current += 1;
    const generation = state.previewGeneration.current;
    if (file === null || !canPreview(draft, file)) {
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

/** Runs work on the chosen file with the dialog's buttons off. */
async function whileBusy(state: UploadState, work: (file: File) => Promise<void>) {
  const file = state.fileRef.current;
  if (file === null) return;
  state.setImportBusy(true);
  await work(file);
  state.setImportBusy(false);
}

function useImport(
  props: PackingListUploadOptions,
  state: UploadState,
  previewFile: ReturnType<typeof usePreview>,
) {
  const t = useMessages();

  /** Shows why an import was refused, on a new preview: what changed since may be the receipt. */
  async function showRefusal(
    refusal: WriteFailureBody,
    sent: { draft: PackingListDraft; file: File },
  ) {
    // A field or file changed meanwhile has its own preview, and the refusal is not about it.
    const isStillShown = () =>
      state.draftRef.current === sent.draft && state.fileRef.current === sent.file;
    if (!isStillShown()) return;
    await previewFile(sent.draft, sent.file);
    if (isStillShown()) state.setFailure(commandRefusalText(refusal, t));
  }

  /** Imports a file whose preview can be imported (`canImport`). */
  async function importAs(preview: PackingListPreview, file: File): Promise<ImportAnswer['kind']> {
    const draft = state.draftRef.current;
    const answer = await commitPreview({ api: props.api, draft, file, preview });
    if (answer.kind === 'imported') {
      props.onImported(answer.result);
      props.onClose();
    } else if (answer.kind === 'unknown') {
      state.setFailure(t('purchasing.packingListUpload.importUnknown'));
    } else {
      await showRefusal(answer.refusal, { draft, file });
    }
    return answer.kind;
  }

  return {
    importPreview: () =>
      whileBusy(state, async (file) => {
        if (state.preview !== null) await importAs(state.preview, file);
      }),
    /** The receipt the file corrects is voided: imports the file if it still previews cleanly. */
    importInPlaceOf: (receipt: string) =>
      whileBusy(state, async (file) => {
        const voidedDocumentNumber = state.preview?.supplierDocumentNumber ?? null;
        const fresh = await previewFile(state.draftRef.current, file);
        const outcome = canImportInPlace(fresh, voidedDocumentNumber)
          ? await importAs(fresh, file)
          : 'refused';
        if (outcome === 'imported') return;
        state.setNotice(
          outcome === 'unknown'
            ? t('purchasing.packingListReplace.voided', { receipt })
            : t('purchasing.packingListReplace.notImported', { receipt }),
        );
        props.onReceiptVoided?.();
      }),
    /** The void did not go through as asked: a new preview shows how the document stands. */
    previewAgain: (notice: string) =>
      whileBusy(state, async (file) => {
        await previewFile(state.draftRef.current, file);
        state.setNotice(notice);
        props.onReceiptVoided?.();
      }),
  };
}

/** The draft, file and preview of the upload dialog, and what its buttons do. */
export function usePackingListUpload(props: PackingListUploadOptions) {
  const state = useUploadState(props.suppliers, props.fixedSupplierId);
  const previewFile = usePreview(props.api, state);
  const imports = useImport(props, state, previewFile);
  const { draft, file, preview, failure, notice, previewing, importBusy, mappingBusy } = state;

  function changeDraft(next: PackingListDraft) {
    state.setDraft(next);
    if (state.fileRef.current !== null) void previewFile(next, state.fileRef.current);
  }

  return {
    draft,
    file,
    preview,
    failure,
    notice,
    previewing,
    importBusy,
    mappingBusy,
    ...imports,
    changeDraft,
    async downloadTemplate() {
      const outcome = await downloadTemplateBytes(props.api, draft.supplierId);
      if (outcome.failure !== null) state.setFailure(outcome.failure);
    },
    async confirmMapping() {
      if (file === null || preview?.suggestedMapping == null) return;
      const next = { ...draft, mapping: preview.suggestedMapping };
      state.setDraft(next);
      state.setMappingBusy(true);
      await previewFile(next, file);
      state.setMappingBusy(false);
    },
    chooseFile(next: File | null) {
      state.setFile(next);
      state.setNotice(null);
      void previewFile(state.draftRef.current, next);
    },
  };
}
