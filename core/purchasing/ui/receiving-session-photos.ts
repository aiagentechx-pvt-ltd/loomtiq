import { useEffect } from 'react';
import {
  packageIssueLimits,
  purchasingLimits,
  type GoodsReceiptDetail,
  type PackageIssue,
} from '@loomtiq/contracts';
import { usePhotoList, type PhotoList } from './photo-picker';
import type { PurchasingReceivingApi } from './purchasing-read-api';
import { discrepancyPhotoCount } from './receiving-draft';
import type { ReceivingLineState } from './receiving-line';
import type { useReceivingUiState } from './receiving-ui-state';

const noIssues: readonly PackageIssue[] = [];

/** Carries the open draft's id, version and photos into the session when a load brings one. `useReceiptNote` takes its note. */
function useAdoptOpenDraft(
  draft: GoodsReceiptDetail | null,
  ui: ReturnType<typeof useReceivingUiState>,
  photos: PhotoList,
) {
  const { setGoodsReceiptId, setVersion } = ui;
  const { showSaved } = photos;
  useEffect(() => {
    if (!draft) return;
    setGoodsReceiptId(draft.id);
    setVersion(draft.version);
    showSaved(draft.photoFileIds);
  }, [draft, setGoodsReceiptId, setVersion, showSaved]);
}

/** Reads a draft's package issues again. The rest of the saved draft stays: a flag changes none of it. */
export function issueReader(args: {
  api: PurchasingReceivingApi;
  openedWith: GoodsReceiptDetail | null;
  ui: ReturnType<typeof useReceivingUiState>;
}) {
  const { api, openedWith, ui } = args;
  /** False when they could not be read. */
  return async (goodsReceiptId: string): Promise<boolean> => {
    const read = await api.goodsReceipt(goodsReceiptId).catch(() => null);
    if (read === null) return false;
    const { packageIssues } = read;
    // The session holds the draft once it saved it; before that it is the one the page opened with.
    ui.setSavedDraft((current) => ({ ...(current ?? openedWith ?? read), packageIssues }));
    return true;
  };
}

/** The receipt's photo list, and how many photos one more discrepancy or package issue may still take. */
export function useSessionPhotos(args: {
  api: PurchasingReceivingApi;
  loaded: { lines: ReceivingLineState[]; draft: GoodsReceiptDetail | null };
  ui: ReturnType<typeof useReceivingUiState>;
  savedDraft: GoodsReceiptDetail | null;
}) {
  const { api, loaded, ui, savedDraft } = args;
  const stored = savedDraft?.packageIssues ?? noIssues;
  const issuePhotoCount = stored.reduce((count, issue) => count + issue.photoFileIds.length, 0);
  const discrepancyPhotos = discrepancyPhotoCount(loaded.lines);
  const receiptPhotoLimit =
    purchasingLimits.photosPerReceiptMax - discrepancyPhotos - issuePhotoCount;
  const receiptPhotos = usePhotoList((file) => api.uploadPhoto(file), receiptPhotoLimit);
  useAdoptOpenDraft(loaded.draft, ui, receiptPhotos);
  const photosLeft = receiptPhotoLimit - receiptPhotos.photos.length;
  const readIssues = issueReader({ api, openedWith: loaded.draft, ui });
  return {
    receiptPhotos,
    keepPhotos: receiptPhotos.addStored,
    discrepancyPhotoLimit: Math.min(purchasingLimits.photosPerDiscrepancyMax, photosLeft),
    packageIssues: {
      stored,
      photoLimit: Math.min(packageIssueLimits.photosPerIssueMax, photosLeft),
      reread: async () => ui.goodsReceiptId !== null && readIssues(ui.goodsReceiptId),
    },
  };
}
