import { useRef, useState } from 'react';
import { Button, ErrorState, LoadingState, Stack, type ActionGrant } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { UserKind } from '@loomtiq/contracts';
import type { BadgePinApi } from './badge-pin-api';
import { useFloorState, type ShownSecret } from './badge-pin-hooks';
import { SecretDialog } from './badge-pin-secret-dialog';
import { BadgeSection, PinSection } from './badge-pin-sections';

export interface BadgePinPanelProps {
  api: BadgePinApi;
  /** A host shows another person by rendering the panel with `key={userId}`, so nothing carries over. */
  userId: string;
  personName: string;
  /** An inactive person gets no PIN: the server refuses it. */
  active: boolean;
  grants: readonly ActionGrant[];
  /** A supplier user has no floor badge or PIN. Undefined, as the server may send it, means staff. */
  userKind: UserKind | undefined;
}

function allows(grants: readonly ActionGrant[], menu: 'badges' | 'pins', action: string): boolean {
  return grants.some(
    (grant) => grant.module === 'access' && grant.menu === menu && grant.actions.includes(action),
  );
}

/**
 * A person's floor badge and PIN: the state of each, issue and revoke. The QR text and the PIN show
 * once, in a dialog that stays up whatever the state read does, and are never read back.
 */
export function BadgePinPanel({ userKind, ...person }: BadgePinPanelProps) {
  const t = useMessages();
  if (userKind === 'supplier') {
    return <p className="lq-section-note">{t('access.floor.supplier')}</p>;
  }
  return <StaffBadgePinPanel {...person} />;
}

/** The last state read failed: the panel still shows what it had, with a way to read again. */
function RefreshFailed({ onRetry }: { onRetry: () => void }) {
  const t = useMessages();
  return (
    <p role="alert">
      {t('access.floor.refreshFailed')} <Button onClick={onRetry}>{t('list.error.retry')}</Button>
    </p>
  );
}

function StaffBadgePinPanel({
  api,
  userId,
  personName,
  active,
  grants,
}: Omit<BadgePinPanelProps, 'userKind'>) {
  const { load, read } = useFloorState(api, userId);
  const [shown, setShown] = useState<ShownSecret | null>(null);
  const badgeHeading = useRef<HTMLHeadingElement>(null);
  const pinHeading = useRef<HTMLHeadingElement>(null);
  const section = { api, userId, onChanged: read, onShow: setShown };
  // A secret issued for another person is never drawn for this one.
  const secret = shown?.userId === userId ? shown : null;

  function closeSecret() {
    const heading = secret?.kind === 'pin' ? pinHeading : badgeHeading;
    setShown(null);
    heading.current?.focus();
  }

  let body = <LoadingState />;
  if (load.kind === 'failed') {
    body = <ErrorState titleKey="access.floor.loadFailed" onRetry={() => void read()} />;
  }
  if (load.kind === 'ready') {
    body = (
      <>
        {load.stale ? <RefreshFailed onRetry={() => void read()} /> : null}
        <BadgeSection
          {...section}
          key={`badge:${userId}`}
          headingRef={badgeHeading}
          personName={personName}
          badge={load.state.badge}
          canIssue={allows(grants, 'badges', 'save')}
          canRevoke={allows(grants, 'badges', 'edit')}
          active={active}
        />
        <PinSection
          {...section}
          key={`pin:${userId}`}
          headingRef={pinHeading}
          pin={load.state.pin}
          canIssue={allows(grants, 'pins', 'save')}
          active={active}
        />
      </>
    );
  }

  return (
    <Stack>
      {body}
      {secret ? (
        <SecretDialog secret={secret} personName={personName} onClose={closeSecret} />
      ) : null}
    </Stack>
  );
}
