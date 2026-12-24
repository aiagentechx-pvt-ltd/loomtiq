import { useState } from 'react';
import type { DeliveryRow } from '@loomtiq/contracts';
import type { ClosingDelivery } from './close-delivery-dialog';
import type { IntegrationApi } from './integration-api';
import { useConnectionHealth } from './use-connection-health';
import { useDeliveryCommands } from './use-delivery-commands';
import { useDeliveryDetail } from './use-delivery-detail';
import { useErrorQueue } from './use-error-queue';

/** What the page of runs and errors shows, and how its parts follow an action or another filter. */
export function useRunsScreen(api: IntegrationApi, startConnectionId: string | undefined) {
  const [connectionId, setConnectionId] = useState(startConnectionId);
  const [closing, setClosing] = useState<ClosingDelivery | null>(null);
  const health = useConnectionHealth(api);
  const queue = useErrorQueue(api, connectionId);
  const [opened, setOpened] = useState<DeliveryRow | null>(null);
  const detail = useDeliveryDetail(api, opened?.deliveryId);

  function readAgain() {
    queue.reload();
    detail.reload();
    void health.read();
  }

  const commands = useDeliveryCommands(api, {
    onAccepted: () => {
      setClosing(null);
      queue.clearPicked();
      readAgain();
    },
    onProblem: readAgain,
  });

  /** A refusal is over. A command whose result is not known stays, and the page offers it. */
  function dropRefusal() {
    if (commands.sendAgain === null) {
      commands.clearProblem();
    }
  }

  return {
    connectionId,
    health,
    opened,
    detail,
    open: setOpened,
    queue,
    commands,
    closing,
    chooseConnection: (chosen: string | undefined) => {
      setConnectionId(chosen);
      if (chosen !== undefined && opened?.connection.id !== chosen) {
        setOpened(null);
      }
      queue.clearPicked();
      dropRefusal();
    },
    openDialog: (chosen: ClosingDelivery) => {
      dropRefusal();
      setClosing(chosen);
    },
    closeDialog: () => {
      setClosing(null);
      dropRefusal();
    },
  };
}
