import { useRef, useState } from 'react';
import {
  itemImportLimits,
  packingListDateFormats,
  packingListFileFormats,
  type ItemImportPreview,
} from '@loomtiq/contracts';
import { translate } from '@loomtiq/ui/shell';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import type { ItemApi, ItemFileFormats, ItemImportFile } from './item-api';
import { turnedAwayReason } from './record-refusal';

const BYTES_PER_MEGABYTE = 1_000_000;
export const fileMegabytesMax = itemImportLimits.fileBytesMax / BYTES_PER_MEGABYTE;

export type ItemImportApi = Pick<ItemApi, 'importTemplateHref' | 'previewImport' | 'commitImport'>;

/** Preselected on the screen, the same as in the purchase order and packing list imports. */
const defaultFormats: ItemFileFormats = {
  decimalSeparator: '.',
  dateFormat: packingListDateFormats[0],
};

/** `failed` can be tried again as it is. After `refused` something else must change first. */
type PreviewState =
  | { kind: 'none' }
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'refused'; reason: string }
  | { kind: 'read'; preview: ItemImportPreview };

/** The chosen item file and what the server found in it. */
export function useItemFile(api: ItemImportApi) {
  const [fileName, setFileName] = useState<string>();
  /** Only a file that passed the checks here, so nothing else can be sent. */
  const [upload, setUpload] = useState<ItemImportFile | null>(null);
  const [previewState, setPreviewState] = useState<PreviewState>({ kind: 'none' });
  const [formats, setFormats] = useState(defaultFormats);
  /** For a file that is still being read when the formats change. */
  const latestFormats = useRef(formats);
  const startStep = useLatestStep();

  async function readPreview(chosen: ItemImportFile) {
    const isLatest = startStep();
    setUpload(chosen);
    setPreviewState({ kind: 'loading' });
    const state = await previewStateOf(api, chosen);
    if (isLatest()) {
      setPreviewState(state);
    }
  }

  function clear() {
    startStep();
    setFileName(undefined);
    setUpload(null);
    setPreviewState({ kind: 'none' });
  }

  async function choose(file: File) {
    const isLatest = startStep();
    setFileName(file.name);
    setUpload(null);
    setPreviewState({ kind: 'loading' });
    const checked = await checkedFile(file);
    if (!isLatest()) {
      return;
    }
    if (!checked.ok) {
      setPreviewState({ kind: 'refused', reason: checked.reason });
      return;
    }
    await readPreview({ ...checked.chosen, ...latestFormats.current });
  }

  function changeFormats(next: ItemFileFormats) {
    latestFormats.current = next;
    setFormats(next);
    if (upload) {
      void readPreview({ ...upload, ...next });
    }
  }

  return {
    fileName,
    formats,
    changeFormats,
    upload,
    previewState,
    choose,
    clear,
    retryPreview: () => {
      if (upload) {
        void readPreview(upload);
      }
    },
  };
}

/**
 * Each call starts a step and gives a check: is this still the latest one? The answer to an earlier
 * file or format is then ignored.
 */
function useLatestStep(): () => () => boolean {
  const lastStep = useRef(0);
  return () => {
    lastStep.current += 1;
    const thisStep = lastStep.current;
    return () => thisStep === lastStep.current;
  };
}

type ChosenFile = Pick<ItemImportFile, 'file' | 'fileFormat'>;
type CheckedFile = { ok: true; chosen: ChosenFile } | { ok: false; reason: string };

/**
 * What the browser can tell before it sends the file, and a copy of the bytes as they are now. The
 * browser cannot read a file that was changed on disk after it was chosen, and an import without an
 * answer could then never be sent again.
 */
async function checkedFile(file: File): Promise<CheckedFile> {
  const fileName = file.name.toLowerCase();
  const fileFormat = packingListFileFormats.find((format) => fileName.endsWith(`.${format}`));
  if (!fileFormat) {
    return { ok: false, reason: translate('item.import.wrongFormat') };
  }
  if (file.size > itemImportLimits.fileBytesMax) {
    const reason = translate('item.import.tooLarge', { megabytes: fileMegabytesMax });
    return { ok: false, reason };
  }
  try {
    const copy = new File([await file.arrayBuffer()], file.name, { type: file.type });
    return { ok: true, chosen: { file: copy, fileFormat } };
  } catch {
    // The browser's own error says nothing that helps. The page asks for the file again.
    return { ok: false, reason: translate('item.import.unreadable') };
  }
}

async function previewStateOf(api: ItemImportApi, chosen: ItemImportFile): Promise<PreviewState> {
  try {
    const result = await api.previewImport(chosen);
    return result.ok
      ? { kind: 'read', preview: result.record }
      : { kind: 'refused', reason: fileRefusalText(result.failure) };
  } catch (error) {
    const reason = turnedAwayReason(error);
    return reason === null ? { kind: 'failed' } : { kind: 'refused', reason };
  }
}

/**
 * Every reason for the whole file. `refusalSentence` reads the fields of a `WRITE-001` only, and an
 * item file is refused under its own codes.
 */
export function fileRefusalText({ message, fields = [] }: WriteFailureBody): string {
  return fields.length === 0 ? message : fields.map((field) => field.message).join(' ');
}
