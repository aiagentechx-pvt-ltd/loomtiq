import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { DeviceData } from '@loomtiq/contracts';
import {
  Button,
  ErrorState,
  InlineAlert,
  LoadingState,
  Stack,
  type ActionGrant,
} from '@loomtiq/ui/form';
import { PageFrame, useBranchClock, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { accessScreenActions } from './actions';
import type { DeviceApi, DevicePlace } from './device-api';
import { DeviceBrowser } from './device-browser';
import { useDeviceChanges } from './device-changes';
import { deviceTitle } from './device-display';
import { DeviceDialogs } from './device-dialogs';
import { useDeviceList, type Load } from './device-list-state';
import { summariseDevices } from './device-model';
import { DeviceSteps } from './device-steps';
import { DeviceTiles } from './device-tiles';
import { usePlaces } from './use-places';

/** The route owns its frame, so the screen names where it sits. */
const DEVICE_CRUMBS: Crumb[] = [
  { labelKey: 'nav.administration' },
  { labelKey: 'access.devices.title' },
];

export interface DeviceScreenProps {
  api: DeviceApi;
  grants: readonly ActionGrant[];
}

/** Lists the shared floor devices, enrols one and revokes one. The credential shows once. */
export function DeviceScreen({ api, grants }: DeviceScreenProps) {
  const actions = useMemo(() => accessScreenActions(grants, 'devices'), [grants]);
  const { load, read, refresh, change, refreshFailed } = useDeviceList(api);
  const places = usePlaces(api);
  const changes = useDeviceChanges(refresh, change);
  const [helpOpen, setHelpOpen] = useState(false);
  const pageRef = useRef<HTMLDivElement>(null);
  const activeCount =
    load.kind === 'ready' ? load.devices.filter((device) => device.state === 'active').length : 0;

  return (
    <DeviceFrame
      canEnrol={actions.create}
      onEnrol={() => {
        changes.setMessage(null);
        changes.setEnrolling(true);
      }}
      activeCount={activeCount}
      onHelp={() => {
        setHelpOpen((open) => !open);
      }}
    >
      <div ref={pageRef} tabIndex={-1}>
        <Stack>
          {changes.message ? <p role="status">{changes.message}</p> : null}
          {places.placesFailed ? <PlacesFailed onRetry={places.retryPlaces} /> : null}
          {refreshFailed && load.kind === 'ready' ? (
            <RefreshFailed onRetry={() => void refresh()} />
          ) : null}
          <DeviceBody
            load={load}
            onRetry={() => void read()}
            places={places.places}
            branchName={places.branchName}
            canRevoke={actions.update}
            onRevoke={(device) => {
              changes.setMessage(null);
              changes.setRevoking(device);
            }}
          />
          {helpOpen ? <RevokeHelp /> : null}
          <DeviceSteps />
        </Stack>
      </div>
      <ScreenDialogs
        api={api}
        places={places}
        changes={changes}
        onRevokeClosed={() => {
          keepFocusOnPage(pageRef.current);
        }}
      />
    </DeviceFrame>
  );
}

interface ScreenDialogsProps {
  api: DeviceApi;
  places: ReturnType<typeof usePlaces>;
  changes: ReturnType<typeof useDeviceChanges>;
  onRevokeClosed: () => void;
}

/** Wires the three dialogs to what the screen holds. */
function ScreenDialogs({ api, places, changes, onRevokeClosed }: ScreenDialogsProps) {
  return (
    <DeviceDialogs
      api={api}
      places={places.activePlaces}
      labelOf={places.labelOf}
      enrolling={changes.enrolling}
      credential={changes.credential}
      revoking={changes.revoking}
      onEnrolClose={changes.closeEnrol}
      enrolIntent={changes.enrolIntent}
      onEnrolled={changes.showEnrolled}
      onCredentialClose={() => {
        changes.setCredential(null);
      }}
      onRevokeClose={() => {
        changes.setRevoking(null);
      }}
      onRevoked={changes.showRevoked}
      onRevokeStale={changes.showStale}
      onRevokeClosed={onRevokeClosed}
    />
  );
}

/** A revoked device leaves its row, so the control that opened the dialog is gone: focus goes to the screen's content instead of the top of the page. */
function keepFocusOnPage(page: HTMLElement | null) {
  if (page && !page.contains(document.activeElement)) {
    page.focus();
  }
}

/** The list was read again after a change and the read failed: what is shown may be out of date. */
function RefreshFailed({ onRetry }: { onRetry: () => void }) {
  const t = useMessages();
  return (
    <InlineAlert
      tone="warning"
      title={t('access.devices.error.refresh')}
      action={{ label: t('list.error.retry'), onClick: onRetry }}
    />
  );
}

/** The branches did not load: naming a device by its branch and adding one both need them. */
function PlacesFailed({ onRetry }: { onRetry: () => void }) {
  const t = useMessages();
  return (
    <InlineAlert
      tone="error"
      title={t('access.devices.error.places')}
      description={t('access.devices.error.placesHint')}
      action={{ label: t('list.error.retry'), onClick: onRetry }}
    />
  );
}

interface DeviceBodyProps {
  load: Load;
  onRetry: () => void;
  places: readonly DevicePlace[];
  branchName: (branchId: string) => string;
  canRevoke: boolean;
  onRevoke: (device: DeviceData) => void;
}

/** The loading and failed states, or the four tiles and the list. */
function DeviceBody({ load, onRetry, places, branchName, canRevoke, onRevoke }: DeviceBodyProps) {
  const t = useMessages();
  const clock = useBranchClock();
  if (load.kind === 'loading') {
    return <LoadingState />;
  }
  if (load.kind === 'failed') {
    return (
      <ErrorState
        titleKey="list.error.load"
        titleVars={{ Entity: t('access.devices.title') }}
        onRetry={onRetry}
      />
    );
  }
  const now = new Date();
  const summary = summariseDevices(load.devices, clock.timeZone, now);
  return (
    <>
      <DeviceTiles
        summary={summary}
        deviceLabel={(device) => deviceTitle(device, branchName(device.branchId))}
      />
      <DeviceBrowser
        devices={load.devices}
        summary={summary}
        places={places}
        branchName={branchName}
        now={now}
        canRevoke={canRevoke}
        onRevoke={onRevoke}
      />
    </>
  );
}

interface DeviceFrameProps {
  canEnrol: boolean;
  onEnrol: () => void;
  activeCount: number;
  onHelp: () => void;
  children: ReactNode;
}

/** The page: its icon, title and subtitle, the Add action, and the count and help link in the footer. */
function DeviceFrame({ canEnrol, onEnrol, activeCount, onHelp, children }: DeviceFrameProps) {
  const t = useMessages();
  return (
    <PageFrame
      crumbs={DEVICE_CRUMBS}
      titleKey="access.devices.title"
      subtitle={t('access.devices.subtitle')}
      icon="monitor"
      actions={
        canEnrol ? (
          <Button primary onClick={onEnrol}>
            {t('access.devices.enrol')}
          </Button>
        ) : null
      }
      footerStart={t(
        activeCount === 1 ? 'access.devices.count.one' : 'access.devices.count.other',
        {
          count: activeCount,
        },
      )}
      footer={
        <Button kind="link" onClick={onHelp}>
          {t('access.devices.revokeHelp.link')}
        </Button>
      }
    >
      {children}
    </PageFrame>
  );
}

/** How to revoke a lost device, opened from the footer link. */
function RevokeHelp() {
  const t = useMessages();
  return (
    <InlineAlert
      tone="info"
      title={t('access.devices.revokeHelp.link')}
      description={t('access.devices.revokeHelp.body')}
    />
  );
}
