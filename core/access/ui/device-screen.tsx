import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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
import type { AssignmentPlace } from './admin-api';
import type { DeviceApi } from './device-api';
import { DeviceBrowser } from './device-browser';
import { deviceTitle } from './device-display';
import { DeviceDialogs } from './device-dialogs';
import type { ShownCredential } from './device-credential-dialog';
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

type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; code: string | null }
  | { kind: 'ready'; devices: DeviceData[] };

function useDeviceList(api: DeviceApi) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const request = useRef(0);
  const read = useCallback(async () => {
    request.current += 1;
    const mine = request.current;
    setLoad({ kind: 'loading' });
    try {
      const result = await api.listDevices();
      if (mine === request.current) {
        setLoad(
          result.ok
            ? { kind: 'ready', devices: result.data }
            : { kind: 'failed', code: result.failure.code },
        );
      }
    } catch {
      if (mine === request.current) {
        setLoad({ kind: 'failed', code: null });
      }
    }
  }, [api]);
  useEffect(() => {
    void read();
  }, [read]);
  return { load, read, setLoad };
}

/** What the screen shows after an action: a message, the credential once, and which dialog is open. */
function useDeviceChanges(
  read: () => Promise<void>,
  setLoad: (update: (load: Load) => Load) => void,
) {
  const t = useMessages();
  const [message, setMessage] = useState<string | null>(null);
  const [credential, setCredential] = useState<ShownCredential | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const [revoking, setRevoking] = useState<DeviceData | null>(null);

  function showRevoked(device: DeviceData) {
    setLoad((current) =>
      current.kind === 'ready'
        ? { ...current, devices: current.devices.map((d) => (d.id === device.id ? device : d)) }
        : current,
    );
    setRevoking(null);
    setMessage(t('access.devices.revoked'));
  }

  function showEnrolled(placeLabel: string, value: string | null) {
    setEnrolling(false);
    setCredential(value ? { placeLabel, value } : null);
    void read();
  }

  return {
    message,
    setMessage,
    credential,
    setCredential,
    enrolling,
    setEnrolling,
    revoking,
    setRevoking,
    showRevoked,
    showEnrolled,
  };
}

/** Lists the shared floor devices, enrols one and revokes one. The credential shows once. */
export function DeviceScreen({ api, grants }: DeviceScreenProps) {
  const actions = useMemo(() => accessScreenActions(grants, 'devices'), [grants]);
  const { load, read, setLoad } = useDeviceList(api);
  const { places, branchName, labelOf } = usePlaces(api);
  const changes = useDeviceChanges(read, setLoad);
  const [helpOpen, setHelpOpen] = useState(false);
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
      <Stack>
        {changes.message ? <p role="status">{changes.message}</p> : null}
        <DeviceBody
          load={load}
          onRetry={() => void read()}
          places={places}
          branchName={branchName}
          canRevoke={actions.update}
          onRevoke={(device) => {
            changes.setMessage(null);
            changes.setRevoking(device);
          }}
        />
        {helpOpen ? <RevokeHelp /> : null}
        <DeviceSteps />
      </Stack>
      <DeviceDialogs
        api={api}
        places={places}
        labelOf={labelOf}
        enrolling={changes.enrolling}
        credential={changes.credential}
        revoking={changes.revoking}
        onEnrolClose={() => {
          changes.setEnrolling(false);
        }}
        onEnrolled={changes.showEnrolled}
        onCredentialClose={() => {
          changes.setCredential(null);
        }}
        onRevokeClose={() => {
          changes.setRevoking(null);
        }}
        onRevoked={changes.showRevoked}
      />
    </DeviceFrame>
  );
}

interface DeviceBodyProps {
  load: Load;
  onRetry: () => void;
  places: readonly AssignmentPlace[];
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
