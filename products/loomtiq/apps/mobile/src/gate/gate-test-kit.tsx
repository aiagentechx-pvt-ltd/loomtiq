import { render } from '@testing-library/react-native';
import type {
  DispatchSheet,
  GatePassRegisterRow,
  GatePassSheet,
  GateStop,
  GateStopReason,
} from '@loomtiq/contracts';
import type { Reachability } from '@loomtiq/mobile-kit';
import { answer, inFieldApp, reply, screenPropsFor, type Call } from '../testing/field-app-frame';
import type { AppRoute } from '../navigation/routes';
import { HeldStopScreen } from './held-stop-screen';
import { PassCheckScreen } from './pass-check-screen';
import { PassListScreen } from './pass-list-screen';

/** 11:12 at the branch, on 21 Dec 2026. */
export const NOW = '2026-12-21T05:42:00.000Z';
export const RECEIPT_ID = '0190a3c4-0000-7000-8000-000000000101';
export const DISPATCH_ID = '0190a3c4-0000-7000-8000-000000000102';
const SUPPLIER = { id: '0190a3c4-0000-7000-8000-000000000103', code: 'S1', name: 'First Fabrics' };
const CLERK = {
  kind: 'employee',
  id: '0190a3c4-0000-7000-8000-000000000104',
  name: 'Asha',
} as const;
const ITEM = { id: '0190a3c4-0000-7000-8000-000000000105', code: 'TW-1', name: 'Twill' };
export const INBOUND_CODE = 'gp-1b4e28ba-2fa1-4d2b-883f-0016d3cca427';
export const OUTBOUND_CODE = 'dp-1b4e28ba-2fa1-4d2b-883f-0016d3cca427';

export const passRow = (overrides: Partial<GatePassRegisterRow> = {}): GatePassRegisterRow => ({
  gatePassId: '0190a3c4-0000-7000-8000-000000000201',
  number: 'GP-0001',
  direction: 'inbound',
  state: 'issued',
  vehicleRef: 'TRK-4471',
  driverName: 'Rahul',
  sealRef: 'SL-220931',
  partyName: 'First Fabrics',
  document: { id: RECEIPT_ID, number: 'ER-0001' },
  paperRef: 'PL-77134',
  issuedAt: '2026-12-20T09:00:00.000Z',
  gateInAt: null,
  gateOutAt: null,
  ...overrides,
});

export const outboundRow = (overrides: Partial<GatePassRegisterRow> = {}): GatePassRegisterRow =>
  passRow({
    gatePassId: '0190a3c4-0000-7000-8000-000000000202',
    number: 'GPO-0001',
    direction: 'outbound',
    vehicleRef: 'TRK-6610',
    partyName: 'Northern Stores',
    document: { id: DISPATCH_ID, number: 'DS-0019' },
    ...overrides,
  });

const inboundSheet: GatePassSheet = {
  expectedReceipt: {
    id: RECEIPT_ID,
    number: 'ER-0001',
    status: 'submitted',
    supplier: SUPPLIER,
    supplierDocumentRef: 'PL-77134',
    expectedArrivalDate: '2026-12-21',
    vehicleRef: 'TRK-4471',
  },
  lines: [
    {
      purchaseOrder: { id: '0190a3c4-0000-7000-8000-000000000106', number: 'PO-1' },
      lineNumber: 1,
      item: ITEM,
      lotCode: 'L-2291',
      packageCount: 120,
      quantity: { value: '5400.000000', unit: 'MTR' },
    },
  ],
  packageCount: 120,
  gatePass: {
    gatePassId: '0190a3c4-0000-7000-8000-000000000201',
    number: 'GP-0001',
    passCode: INBOUND_CODE,
    vehicleRef: 'TRK-4471',
    driverName: 'Rahul',
    sealRef: 'SL-220931',
    issuedBy: { kind: 'buyer', id: CLERK.id, name: CLERK.name },
    issuedAt: '2026-12-20T09:00:00.000Z',
  },
};

const dispatchSheet: DispatchSheet = {
  dispatchId: DISPATCH_ID,
  number: 'DS-0019',
  status: 'ready',
  version: 1,
  branchName: 'North',
  businessDate: '2026-12-21',
  customerName: 'Northern Stores',
  customerReference: 'SO-1',
  destination: null,
  vehicleRef: 'TRK-6610',
  driverName: 'Rahul',
  sealRef: 'SL-220931',
  deliveryNoteRef: 'DN-7',
  passNumber: 'GPO-0001',
  passCode: OUTBOUND_CODE,
  createdBy: { id: CLERK.id, name: CLERK.name },
  createdAt: '2026-12-21T03:00:00.000Z',
  shipped: null,
  lines: [
    {
      lineNumber: 1,
      stockKeyId: '0190a3c4-0000-7000-8000-000000000107',
      item: ITEM,
      variant: null,
      place: { id: '0190a3c4-0000-7000-8000-000000000108', code: 'SHIP-1' },
      lotCode: 'L-2291',
      quantity: { value: '44.000000', unit: 'MTR' },
      handlingUnit: { id: '0190a3c4-0000-7000-8000-000000000109', code: 'R-0054', typeKey: 'roll' },
      namedUnit: null,
    },
  ],
  unitCount: 44,
};

const context = {
  company: null,
  division: null,
  branch: null,
  employee: { code: 'E0042', name: 'Ravi' },
  lastSignInAt: null,
  timeZone: 'Asia/Kolkata',
  businessDate: '2026-12-21',
};

type Answers = () => Promise<Response>;

interface GateServer {
  /** The passes of the branch; a search finds the ones whose number or vehicle holds its text. */
  rows: readonly GatePassRegisterRow[];
  register: Answers;
  inbound: Answers;
  outbound: Answers;
  /** True when no dispatch has the code that is looked up. */
  isDispatchUnknown: boolean;
  posts: Answers[];
  /** What the person may do with vehicles stopped at the gate. */
  stopActions: readonly string[];
  menu: Answers;
  /** The vehicles held at the gate. */
  stops: readonly GateStop[];
  reasons: Answers;
}

export const REASONS: readonly GateStopReason[] = [
  { code: 'papers_missing', label: 'Papers missing', noteRequired: false },
  { code: 'not_expected', label: 'Not expected', noteRequired: false },
  { code: 'other', label: 'Other', noteRequired: true },
];

export const STOP_ID = '0190a3c4-0000-7000-8000-000000000501';

export const heldStop = (overrides: Partial<GateStop> = {}): GateStop => ({
  id: STOP_ID,
  status: 'held',
  vehicleRef: 'TRK-4471',
  driverName: 'Rahul',
  expectedReceipts: [{ id: RECEIPT_ID, number: 'ER-0001' }],
  reasonCode: 'papers_missing',
  note: 'No transport document',
  photoFileIds: [],
  stoppedBy: CLERK,
  stoppedAt: '2026-12-21T04:32:00.000Z',
  decision: null,
  heldSeconds: 4200,
  asOf: NOW,
  ...overrides,
});

/** The reads that every pass makes about stops: the person's rights and the pack's reasons. */
function stopAnswer(url: string, server: Partial<GateServer>) {
  const { stopActions = ['view', 'save', 'edit'], stops = [] } = server;
  if (url.includes('/auth/menu')) {
    const menus = [{ module: 'gate', menu: 'stop', actions: stopActions }];
    return server.menu?.() ?? answer(200, { menus });
  }
  if (url.includes('/gate/stops?')) {
    return reply({ rows: stops, nextPageToken: null, total: stops.length });
  }
  if (url.includes('/gate/stops/')) return reply(stops.find(({ id }) => url.endsWith(id)));
  if (url.includes('/stop-reasons')) return server.reasons?.() ?? reply(REASONS);
  return undefined;
}

function registerAnswer(url: string, rows: readonly GatePassRegisterRow[]) {
  const wanted = new URL(url).searchParams;
  const search = (wanted.get('search') ?? '').toUpperCase();
  const direction = wanted.get('direction');
  const found = rows.filter(
    (row) =>
      (direction === null || row.direction === direction) &&
      `${row.number} ${row.vehicleRef}`.toUpperCase().includes(search),
  );
  return reply({ rows: found, nextPageToken: null });
}

/** The gate's server: the register, the sheet of either pass, and the answers to what is sent. */
export function gateServer(server: Partial<GateServer> = {}): Call[] {
  const calls: Call[] = [];
  const { rows = [passRow(), outboundRow()], posts = [] } = server;
  globalThis.fetch = (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });
    if (method === 'POST') {
      return (posts.length > 1 ? posts.shift() : posts[0])?.() ?? answer(500, {});
    }
    const aboutStops = stopAnswer(url, server);
    if (aboutStops !== undefined) return aboutStops;
    if (url.includes('/auth/context')) return reply(context);
    if (url.includes('/gate/pass-register')) {
      return server.register?.() ?? registerAnswer(url, rows);
    }
    if (url.includes('/dispatches/lookup')) {
      return reply({ dispatch: server.isDispatchUnknown ? null : dispatchSheet });
    }
    if (url.includes('/shipping/')) return (server.outbound ?? (() => reply(dispatchSheet)))();
    return (server.inbound ?? (() => reply(inboundSheet)))();
  };
  return calls;
}

export async function renderPassList(
  connection: Reachability = 'online',
  route: AppRoute = { name: 'gatePasses' },
) {
  const opened: AppRoute[] = [];
  const props = {
    ...screenPropsFor(route, connection),
    push: (route: AppRoute) => {
      opened.push(route);
    },
  };
  await render(inFieldApp(<PassListScreen {...props} />));
  return { opened };
}

export const inboundRoute = {
  name: 'gatePass',
  direction: 'inbound',
  number: 'GP-0001',
  documentId: RECEIPT_ID,
} as const satisfies AppRoute;
export const outboundRoute = {
  name: 'gatePass',
  direction: 'outbound',
  number: 'GPO-0001',
  documentId: DISPATCH_ID,
} as const satisfies AppRoute;

export async function renderHeldStop() {
  const wentBackTo: AppRoute[] = [];
  const props = {
    ...screenPropsFor({ name: 'heldStop', gateStopId: STOP_ID, vehicle: 'TRK-4471' }, 'online'),
    backTo: (listed: AppRoute) => {
      wentBackTo.push(listed);
    },
  };
  await render(inFieldApp(<HeldStopScreen {...props} />));
  return { wentBackTo };
}

export async function renderPass(route: AppRoute, connection: Reachability = 'online') {
  /** The routes the screen went back to. */
  const wentBackTo: AppRoute[] = [];
  const props = {
    ...screenPropsFor(route, connection),
    backTo: (listed: AppRoute) => {
      wentBackTo.push(listed);
    },
  };
  const view = await render(inFieldApp(<PassCheckScreen {...props} />));
  return { leave: () => view.unmount(), wentBackTo };
}
