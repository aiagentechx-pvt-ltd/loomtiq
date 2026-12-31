import { useEffect, useEffectEvent, useRef } from 'react';
import type { GoodsReceiptDetail } from '@loomtiq/contracts';
import type { ReceivingView, useReceivingUiState } from './receiving-ui-state';

/** Focus follows the page that opens, so a keyboard user is not left on a button that went. */
export function useHeadingFocusOnViewChange(args: {
  reviewShown: boolean;
  /** Also when the page first shows, such as after a discard: the pressed button is gone then. */
  focusAtFirst: boolean;
}) {
  const { reviewShown, focusAtFirst } = args;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shownBefore = useRef(focusAtFirst ? null : reviewShown);
  useEffect(() => {
    if (shownBefore.current === reviewShown) return;
    shownBefore.current = reviewShown;
    headingRef.current?.focus();
  }, [reviewShown]);
  return headingRef;
}

/**
 * The review shows only when it was asked for and the draft is saved: after Review & confirm GRN
 * here, or because the page opened with an open draft. Asked for any other way, such as an address
 * with no draft behind it, it is told to the host once that the page stays on receiving.
 */
export function useReviewState(args: {
  ui: ReturnType<typeof useReceivingUiState>;
  /** The draft the page opened with, if any. */
  openedWith: GoodsReceiptDetail | null;
  ready: boolean;
  view: ReceivingView;
  leaveReview: () => void;
}) {
  const { ui, openedWith, ready, view } = args;
  const savedDraft = ui.savedDraft ?? openedWith;
  const asked = view === 'review';
  const reviewShown = asked && savedDraft !== null && (ui.reviewOpened || openedWith !== null);
  const leave = useEffectEvent(args.leaveReview);
  useEffect(() => {
    if (ready && asked && !reviewShown) leave();
  }, [ready, asked, reviewShown]);
  return { savedDraft, reviewShown };
}
