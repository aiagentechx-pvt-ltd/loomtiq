import { useRef, useState, type RefObject } from 'react';
import type { PersonFloorState, PinState } from '@loomtiq/contracts';
import { Button, ConfirmDialog, useIntentCommandId, type ChipTone } from '@loomtiq/ui/form';
import { useBranchClock, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { BadgePinApi } from './badge-pin-api';
import { ButtonRow, IdentityCheckChoice, PanelCard, type CheckMethod } from './badge-pin-card';
import { useRequest, type ShownSecret } from './badge-pin-hooks';

const WRITE_NOT_FOUND = 'WRITE-002';

const PIN_STATE_KEYS: Record<PinState, MessageKey> = {
  none: 'access.pins.state.none',
  'must-change': 'access.pins.state.must-change',
  set: 'access.pins.state.set',
};

const PIN_STATE_TONES: Record<PinState, ChipTone> = {
  none: 'neutral',
  'must-change': 'warning',
  set: 'success',
};

export interface SectionProps {
  api: BadgePinApi;
  userId: string;
  /** The state changed on the server: read it again. */
  onChanged: () => Promise<void>;
  onShow: (secret: ShownSecret) => void;
  /** The section's heading, where focus returns when the control that was used goes away. */
  headingRef: RefObject<HTMLHeadingElement | null>;
}

function useBadgeActions({ api, userId, onChanged, onShow, headingRef }: SectionProps) {
  const request = useRequest();
  const intents = useIntentCommandId();
  // The server reads a revoked badge as none, so "revoked" shows only right after a revoke here.
  const [revokedHere, setRevokedHere] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const revokedNow = useRef(false);

  async function issue() {
    const answer = await request.run(
      () => api.issueBadge({ commandId: intents.commandIdFor(`badge:${userId}`), userId }),
      'access.badges.error.issue',
    );
    if (!answer) {
      return;
    }
    intents.finish();
    setRevokedHere(false);
    onShow({ kind: 'badge', userId, value: answer.qrPayload });
    await onChanged();
  }

  async function revoke() {
    const answer = await request.run(
      () => api.revokeBadge({ commandId: intents.commandIdFor(`revoke:${userId}`), userId }),
      'access.badges.error.revoke',
      (code) => {
        if (code === WRITE_NOT_FOUND) {
          void onChanged();
        }
      },
    );
    if (!answer) {
      return;
    }
    intents.finish();
    revokedNow.current = true;
    setConfirming(false);
    setRevokedHere(true);
    headingRef.current?.focus();
    await onChanged();
  }

  // The Revoke button is gone after a revoke: put focus on the section instead.
  function restoreFocus() {
    if (revokedNow.current) {
      revokedNow.current = false;
      headingRef.current?.focus();
    }
  }

  return { request, revokedHere, confirming, setConfirming, restoreFocus, issue, revoke };
}

/** What the badge line says and how it is toned. */
function useBadgeState(badge: PersonFloorState['badge'], revokedHere: boolean) {
  const t = useMessages();
  const clock = useBranchClock();
  if (!badge) {
    return {
      stateText: t(revokedHere ? 'access.badges.revoked' : 'access.badges.none'),
      tone: revokedHere ? 'error' : 'neutral',
    } satisfies { stateText: string; tone: ChipTone };
  }
  const stateText = badge.expiresAt
    ? t('access.badges.expires', { date: clock.formatDateTime(badge.expiresAt) })
    : t('access.badges.noExpiry');
  return { stateText, tone: 'success' } satisfies { stateText: string; tone: ChipTone };
}

/** Why nothing can be issued: the person is inactive. */
function InactiveNote({ show, labelKey }: { show: boolean; labelKey: MessageKey }) {
  const t = useMessages();
  return show ? <p className="lq-section-note">{t(labelKey)}</p> : null;
}

export function BadgeSection({
  personName,
  badge,
  canIssue,
  canRevoke,
  active,
  ...section
}: SectionProps & {
  personName: string;
  badge: PersonFloorState['badge'];
  canIssue: boolean;
  canRevoke: boolean;
  active: boolean;
}) {
  const t = useMessages();
  const actions = useBadgeActions(section);
  const { request } = actions;

  const { stateText, tone } = useBadgeState(badge, actions.revokedHere);

  return (
    <PanelCard
      headingId="badge-heading"
      headingRef={section.headingRef}
      title={t('access.badges.title')}
      state={{ text: stateText, tone }}
      description={t('access.badges.description')}
    >
      {request.error && !actions.confirming ? <p role="alert">{request.error}</p> : null}
      <InactiveNote show={canIssue && !active} labelKey="access.badges.inactive" />
      <ButtonRow>
        {canIssue && active ? (
          <Button primary disabled={request.busy} onClick={() => void actions.issue()}>
            {t(badge ? 'access.badges.replace' : 'access.badges.issue')}
          </Button>
        ) : null}
        {canRevoke && badge ? (
          <Button danger disabled={request.busy} onClick={() => actions.setConfirming(true)}>
            {t('access.badges.revoke')}
          </Button>
        ) : null}
      </ButtonRow>
      <ConfirmDialog
        open={actions.confirming}
        titleKey="access.badges.revokeConfirm.title"
        body={t('access.badges.revokeConfirm.body', { person: personName })}
        danger
        confirmKey="access.badges.revoke"
        busy={request.busy}
        onConfirm={() => void actions.revoke()}
        onCancel={() => {
          request.clearError();
          actions.setConfirming(false);
        }}
        afterClose={actions.restoreFocus}
      >
        {request.error ? <p role="alert">{request.error}</p> : null}
      </ConfirmDialog>
    </PanelCard>
  );
}

function usePinActions({ api, userId, onChanged, onShow }: SectionProps) {
  const request = useRequest();
  const intents = useIntentCommandId();
  const [method, setMethod] = useState<CheckMethod | null>(null);

  async function issue(checkedBy: CheckMethod) {
    const answer = await request.run(
      () =>
        api.issuePin({
          commandId: intents.commandIdFor(`pin:${userId}:${checkedBy}`),
          userId,
          identityCheck: { method: checkedBy },
        }),
      'access.pins.error.issue',
    );
    if (!answer) {
      return;
    }
    intents.finish();
    setMethod(null);
    onShow({ kind: 'pin', userId, value: answer.temporaryPin, expiresAt: answer.expiresAt });
    await onChanged();
  }

  return { request, method, setMethod, issue };
}

export function PinSection({
  pin,
  canIssue,
  active,
  ...section
}: SectionProps & { pin: PinState; canIssue: boolean; active: boolean }) {
  const t = useMessages();
  const { request, method, setMethod, issue } = usePinActions(section);

  return (
    <PanelCard
      headingId="pin-heading"
      headingRef={section.headingRef}
      title={t('access.pins.title')}
      state={{ text: t(PIN_STATE_KEYS[pin]), tone: PIN_STATE_TONES[pin] }}
      description={t('access.pins.description')}
    >
      {request.error ? <p role="alert">{request.error}</p> : null}
      <InactiveNote show={canIssue && !active} labelKey="access.pins.inactive" />
      {canIssue && active ? (
        <>
          <IdentityCheckChoice method={method} onChange={setMethod} />
          <ButtonRow>
            <Button
              primary
              disabled={method === null || request.busy}
              onClick={() => {
                if (method) {
                  void issue(method);
                }
              }}
            >
              {t('access.pins.issue')}
            </Button>
          </ButtonRow>
        </>
      ) : null}
    </PanelCard>
  );
}
