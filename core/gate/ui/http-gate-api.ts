import {
  assignDockDoorResultSchema,
  dockDoorReadPaths,
  dockDoorResultSchema,
  dockDoorsSchema,
  dockScheduleSchema,
  dockSlotReadPaths,
  dockSlotResultSchema,
  dockSlotSchema,
  gatePassRegisterPaths,
  gatePassRegisterSchema,
  gateReadPaths,
  gateStopReadPaths,
  gateStopReasonSchema,
  gateStopResultSchema,
  gateStopSchema,
  gateStopsSchema,
  gateVisitResultSchema,
  gateVisitSchema,
  onSiteVisitsSchema,
  type RecordGateInInput,
  type RecordGateOutInput,
} from '@loomtiq/contracts';
import { z } from 'zod';
import { readCommandRefusal, readWriteSuccessData, withPathId } from '@loomtiq/write/envelope';
import type {
  DockSlotWriteResult,
  GateApi,
  GateStopWriteResult,
  GateWriteResult,
} from './gate-api';

/** Paths the controller serves. Kept here so the merged GATE-T00 contract is not edited. */
const gateCommandPaths = {
  recordGateIn: '/v1/gate/visits',
  recordGateOut: '/v1/gate/visits/{gateVisitId}/gate-out',
  holdVehicle: '/v1/gate/stops',
  turnVehicleAway: '/v1/gate/stops/turn-away',
  turnHeldVehicleAway: '/v1/gate/stops/{gateStopId}/turn-away',
  saveDockDoor: '/v1/gate/dock-doors',
  assignDockDoor: '/v1/gate/visits/{gateVisitId}/dock-door',
  bookDockSlot: '/v1/gate/dock-slots',
  changeDockSlot: '/v1/gate/dock-slots/{dockSlotId}/change',
  cancelDockSlot: '/v1/gate/dock-slots/{dockSlotId}/cancel',
} as const;

/** The `?name=value&…` part of a read; empty when the query has none. */
function queryString(query: Readonly<Record<string, unknown>> = {}): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined) params.set(name, String(value));
  }
  const text = params.toString();
  return text === '' ? '' : `?${text}`;
}

type Send = (path: string, init?: RequestInit) => Promise<Response>;

type CommandAnswer = { ok: true; body: unknown } | Extract<GateWriteResult, { ok: false }>;

async function postCommand(send: Send, path: string, command: unknown): Promise<CommandAnswer> {
  const response = await send(path, { method: 'POST', body: JSON.stringify(command) });
  if (!response.ok) {
    return { ok: false, failure: await readCommandRefusal(response) };
  }
  return { ok: true, body: await readWriteSuccessData(response) };
}

async function postVisit(send: Send, path: string, command: unknown): Promise<GateWriteResult> {
  const answer = await postCommand(send, path, command);
  return answer.ok ? { ok: true, visit: gateVisitResultSchema.parse(answer.body) } : answer;
}

async function postStop(send: Send, path: string, command: unknown): Promise<GateStopWriteResult> {
  const answer = await postCommand(send, path, command);
  return answer.ok ? { ok: true, stop: gateStopResultSchema.parse(answer.body) } : answer;
}

type StopCalls = Pick<
  GateApi,
  'stops' | 'stop' | 'stopReasons' | 'holdVehicle' | 'turnVehicleAway' | 'turnHeldVehicleAway'
>;

function stopCalls(send: Send): StopCalls {
  return {
    async stops(query) {
      const response = await send(`${gateStopReadPaths.stops}${queryString(query)}`);
      if (!response.ok) {
        throw new Error('The vehicles held at the gate could not be loaded.');
      }
      return gateStopsSchema.parse(await readWriteSuccessData(response));
    },
    async stop(gateStopId) {
      const response = await send(withPathId(gateStopReadPaths.stop, '{gateStopId}', gateStopId));
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error('The gate stop could not be loaded.');
      }
      return gateStopSchema.parse(await readWriteSuccessData(response));
    },
    async stopReasons() {
      const response = await send(gateStopReadPaths.reasons);
      if (!response.ok) {
        throw new Error('The stop reasons could not be loaded.');
      }
      return z.array(gateStopReasonSchema).parse(await readWriteSuccessData(response));
    },
    holdVehicle: (command) => postStop(send, gateCommandPaths.holdVehicle, command),
    turnVehicleAway: (command) => postStop(send, gateCommandPaths.turnVehicleAway, command),
    turnHeldVehicleAway: (command) =>
      postStop(
        send,
        withPathId(gateCommandPaths.turnHeldVehicleAway, '{gateStopId}', command.gateStopId),
        command,
      ),
  };
}

type DoorCalls = Pick<GateApi, 'dockDoors' | 'saveDockDoor' | 'assignDockDoor'>;

function doorCalls(send: Send): DoorCalls {
  return {
    async dockDoors(query) {
      const response = await send(`${dockDoorReadPaths.doors}${queryString(query)}`);
      if (!response.ok) {
        throw new Error('The dock doors could not be loaded.');
      }
      return dockDoorsSchema.parse(await readWriteSuccessData(response));
    },
    async saveDockDoor(command) {
      const answer = await postCommand(send, gateCommandPaths.saveDockDoor, command);
      return answer.ok ? { ok: true, door: dockDoorResultSchema.parse(answer.body) } : answer;
    },
    async assignDockDoor(command) {
      const path = withPathId(
        gateCommandPaths.assignDockDoor,
        '{gateVisitId}',
        command.gateVisitId,
      );
      const answer = await postCommand(send, path, command);
      return answer.ok
        ? { ok: true, assigned: assignDockDoorResultSchema.parse(answer.body) }
        : answer;
    },
  };
}

async function postSlot(send: Send, path: string, command: unknown): Promise<DockSlotWriteResult> {
  const answer = await postCommand(send, path, command);
  return answer.ok ? { ok: true, slot: dockSlotResultSchema.parse(answer.body) } : answer;
}

type SlotCalls = Pick<
  GateApi,
  'dockSchedule' | 'dockSlot' | 'bookDockSlot' | 'changeDockSlot' | 'cancelDockSlot'
>;

function slotCalls(send: Send): SlotCalls {
  return {
    async dockSchedule(query) {
      const response = await send(`${dockSlotReadPaths.schedule}${queryString(query)}`);
      if (!response.ok) {
        throw new Error('The dock schedule could not be loaded.');
      }
      return dockScheduleSchema.parse(await readWriteSuccessData(response));
    },
    async dockSlot(dockSlotId) {
      const response = await send(withPathId(dockSlotReadPaths.slot, '{dockSlotId}', dockSlotId));
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error('The dock slot could not be loaded.');
      }
      return dockSlotSchema.parse(await readWriteSuccessData(response));
    },
    bookDockSlot: (command) => postSlot(send, gateCommandPaths.bookDockSlot, command),
    changeDockSlot: (command) =>
      postSlot(
        send,
        withPathId(gateCommandPaths.changeDockSlot, '{dockSlotId}', command.dockSlotId),
        command,
      ),
    cancelDockSlot: (command) =>
      postSlot(
        send,
        withPathId(gateCommandPaths.cancelDockSlot, '{dockSlotId}', command.dockSlotId),
        command,
      ),
  };
}

/** Browser client for the gate routes. The shell proxies `/v1` to the api. */
export function httpGateApi(fetchImpl: typeof fetch = fetch): GateApi {
  const send: Send = (path, init = {}) =>
    fetchImpl(path, {
      ...init,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', ...init.headers },
    });

  return {
    async onSite(query) {
      const response = await send(`${gateReadPaths.onSite}${queryString(query)}`);
      if (!response.ok) {
        throw new Error('The on-site visits could not be loaded.');
      }
      return onSiteVisitsSchema.parse(await readWriteSuccessData(response));
    },
    async visit(gateVisitId) {
      const response = await send(withPathId(gateReadPaths.visit, '{gateVisitId}', gateVisitId));
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error('The gate visit could not be loaded.');
      }
      return gateVisitSchema.parse(await readWriteSuccessData(response));
    },
    recordGateIn: (command: RecordGateInInput) =>
      postVisit(send, gateCommandPaths.recordGateIn, command),
    recordGateOut: (command: RecordGateOutInput) =>
      postVisit(
        send,
        withPathId(gateCommandPaths.recordGateOut, '{gateVisitId}', command.gateVisitId),
        command,
      ),
    async passRegister(query) {
      const response = await send(`${gatePassRegisterPaths.register}${queryString(query)}`);
      if (!response.ok) {
        throw new Error('The gate passes could not be loaded.');
      }
      return gatePassRegisterSchema.parse(await readWriteSuccessData(response));
    },
    ...stopCalls(send),
    ...doorCalls(send),
    ...slotCalls(send),
  };
}
