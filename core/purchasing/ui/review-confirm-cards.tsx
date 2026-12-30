import type { GoodsReceiptDetail } from '@loomtiq/contracts';
import {
  ApprovalTrail,
  Button,
  ChoiceTiles,
  ColumnPair,
  quantityText,
  SectionCard,
  StatusChip,
  StatusRows,
  type ApprovalTrailStep,
  type ChipTone,
  type ChoiceTileItem,
  type StatusRowsRow,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { settlesClaims } from './claim-replacement-logic';
import { NOT_CONNECTED, type PostingState } from './inbound-tile-ports';
import { ReceiptNoteField } from './receipt-note';
import { ReviewActionButtons } from './review-actions';
import { confirmEffects, type Effect, type EffectState } from './review-effects';
import { confirmModeOf, hasShortage, type ConfirmMode } from './review-decision-rows';
import type { ReceivingSession } from './receiving-session';
import type { WaitingFigures } from './waiting-panel';

type Translate = ReturnType<typeof useMessages>;

const QUANTITY_SEPARATOR = ', ';

const stateTones: Record<EffectState, ChipTone> = {
  onConfirm: 'neutral',
  done: 'success',
  notSetUp: 'neutral',
  nothing: 'neutral',
  noClaim: 'neutral',
};

function effectLabel(effect: Effect, t: Translate): string {
  const quantities = effect.quantities.map((total) => quantityText(total)).join(QUANTITY_SEPARATOR);
  switch (effect.key) {
    case 'number':
      return effect.state === 'done' && effect.number !== null
        ? t('purchasing.review.effect.numberDone', { number: effect.number })
        : t('purchasing.review.effect.number');
    case 'posting':
      if (effect.state === 'nothing') return t('purchasing.review.effect.nothing');
      return effect.state === 'done'
        ? t('purchasing.review.effect.postingDone', { quantities })
        : t('purchasing.review.effect.posting', { quantities });
    case 'inspection':
      return t('purchasing.review.effect.inspection');
    case 'waiting':
      return t('purchasing.review.effect.waiting');
    case 'stillExpected':
      return t('purchasing.review.effect.stillExpected', { quantities });
    case 'claim':
      if (effect.state === 'noClaim') return t('purchasing.review.effect.noClaim');
      return effect.state === 'done'
        ? t('purchasing.review.effect.claimDone')
        : t('purchasing.review.effect.claim');
    case 'connectedSystem':
      return t('purchasing.review.effect.connectedSystem');
    case 'supplierPortal':
      return t('purchasing.review.effect.supplierPortal');
    case 'putAway':
      return t('purchasing.review.effect.putAway');
    default: {
      const unknownKey: never = effect.key;
      throw new Error(`Confirm effect ${String(unknownKey)} has no wording.`);
    }
  }
}

type RowStanding = Pick<StatusRowsRow, 'detail' | 'chip'>;

function effectStanding(effect: Effect, t: Translate): RowStanding {
  return {
    chip: (
      <StatusChip tone={stateTones[effect.state]}>
        {t(`purchasing.review.state.${effect.state}`)}
      </StatusChip>
    ),
  };
}

/** How the branch's documents stand with the connected system. It says nothing about this one receipt. */
function postingStanding(
  postings: Exclude<PostingState, { kind: 'not_connected' }>,
  t: Translate,
): RowStanding {
  switch (postings.kind) {
    case 'ready': {
      const { failed, pending } = postings.backlog;
      return {
        detail: t('purchasing.postings.branchFigures', { failed, pending }),
        chip: (
          <StatusChip tone={failed > 0 ? 'error' : 'neutral'}>
            {t(failed > 0 ? 'purchasing.postings.hasFailed' : 'purchasing.postings.connected')}
          </StatusChip>
        ),
      };
    }
    case 'failed':
      return {
        detail: t('purchasing.summary.tileError'),
        chip: <Button onClick={postings.onRetry}>{t('list.error.retry')}</Button>,
      };
    case 'loading':
      // The same button as after a failed read, so a person who pressed it keeps the focus.
      return { chip: <Button busy>{t('list.loading')}</Button> };
    case 'no_access':
      return {
        detail: t('purchasing.summary.noAccess'),
        chip: <StatusChip tone="neutral">{t('state.noAccess')}</StatusChip>,
      };
  }
}

function effectRows(
  effects: readonly Effect[],
  postings: PostingState,
  t: Translate,
): StatusRowsRow[] {
  return effects.map((effect) => ({
    key: effect.key,
    label: effectLabel(effect, t),
    // confirmEffects knows only the receipt and calls this row notSetUp; the host's state replaces that.
    ...(effect.key === 'connectedSystem' && postings.kind !== 'not_connected'
      ? postingStanding(postings, t)
      : effectStanding(effect, t)),
  }));
}

function approvalSteps(draft: GoodsReceiptDetail): ApprovalTrailStep[] {
  const submitted: ApprovalTrailStep = {
    key: 'submitted',
    kind: 'submitted',
    person: draft.lastSavedBy.name,
    state: 'done',
  };
  if (draft.status === 'confirmed') {
    return [submitted, { key: 'approved', kind: 'approved', person: '', state: 'done' }];
  }
  return [
    submitted,
    // Never 'yours': the screen cannot tell an approver from the person who saved the draft.
    { key: 'waiting', kind: 'waiting', person: '', state: 'current' },
  ];
}

function ApprovalInset({
  session,
  draft,
}: {
  session: ReceivingSession;
  draft: GoodsReceiptDetail;
}) {
  const t = useMessages();
  // A decision changed since the last save can bring a line within tolerance, or beyond it.
  const needsApproval = session.lines.some((line) => line.needsApproval);
  return (
    <SectionCard title={t('purchasing.review.approval.title')} variant="inset">
      {needsApproval ? (
        <>
          <ApprovalTrail steps={approvalSteps(draft)} />
          <p className="lq-section-note">{t('purchasing.review.approval.needed')}</p>
        </>
      ) : (
        <p className="lq-section-note">
          {settlesClaims(session.lines)
            ? t('purchasing.review.approval.settlesClaims')
            : t('purchasing.review.approval.notNeeded')}
        </p>
      )}
    </SectionCard>
  );
}

/** The two ways to confirm. The chosen one follows from the decisions, so it is never stored. */
function ConfirmModeTiles({
  session,
  draft,
}: {
  session: ReceivingSession;
  draft: GoodsReceiptDetail;
}) {
  const t = useMessages();
  const mode = confirmModeOf(session.lines);
  const locked = session.busy || session.confirmedNumber !== null;
  const canBePartial = draft.expectedReceiptId !== null && hasShortage(session.lines);
  const modes: ChoiceTileItem<ConfirmMode>[] = [
    {
      key: 'full',
      title: t('purchasing.review.confirm.full'),
      description: t('purchasing.review.confirm.fullDetail'),
      disabled: locked,
    },
    {
      key: 'partial',
      title: t('purchasing.review.confirm.partial'),
      description: t('purchasing.review.confirm.partialDetail'),
      note: canBePartial ? undefined : t('purchasing.review.confirm.partialReason'),
      disabled: locked || !canBePartial,
    },
  ];
  return (
    <>
      <ChoiceTiles
        size="rows"
        aria-label={t('purchasing.review.confirm.choice')}
        items={modes}
        value={mode}
        onChange={session.setConfirmMode}
      />
      {mode === null ? (
        <p className="lq-section-note" role="status">
          {t('purchasing.review.confirm.lineByLine')}
        </p>
      ) : null}
    </>
  );
}

function HowToConfirmCard(props: { session: ReceivingSession; draft: GoodsReceiptDetail }) {
  const t = useMessages();
  const { session } = props;
  return (
    <SectionCard title={t('purchasing.review.confirm.title')}>
      <ConfirmModeTiles session={session} draft={props.draft} />
      <ReceiptNoteField
        note={session.note}
        // The answer of a save fills the field, so what is typed meanwhile would be lost.
        readOnly={session.busy || session.confirmedNumber !== null}
      />
      <ApprovalInset session={session} draft={props.draft} />
      <ReviewActionButtons session={session} />
    </SectionCard>
  );
}

function WhatHappensCard(props: {
  session: ReceivingSession;
  draft: GoodsReceiptDetail;
  waiting: WaitingFigures;
  postings: PostingState;
}) {
  const t = useMessages();
  // The page's lines can still change after the confirm; what was recorded cannot.
  const { lines } = props.draft.status === 'confirmed' ? props.draft : props.session;
  const decisions = lines.flatMap((line) => line.discrepancies);
  const effects = confirmEffects(props.draft, props.waiting, decisions);
  return (
    <SectionCard title={t('purchasing.review.effects.title')}>
      <StatusRows rows={effectRows(effects, props.postings, t)} />
    </SectionCard>
  );
}

/** The review's two cards: how to confirm, with the approval and the buttons, and what confirming does. */
export function ReviewConfirmCards(props: {
  session: ReceivingSession;
  draft: GoodsReceiptDetail;
  waiting: WaitingFigures;
  /** How the branch's documents stand with the connected system; without it the row says "Not set up". */
  postings?: PostingState;
}) {
  return (
    <ColumnPair
      first={<HowToConfirmCard session={props.session} draft={props.draft} />}
      second={
        <WhatHappensCard
          session={props.session}
          draft={props.draft}
          waiting={props.waiting}
          postings={props.postings ?? NOT_CONNECTED}
        />
      }
    />
  );
}
