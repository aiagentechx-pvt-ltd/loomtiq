import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react';
import {
  beatEveryMs,
  idlePhase,
  nextCheckInMs,
  outcomeOf,
  readSessionView,
  type IdleClock,
  type IdlePhase,
  type SessionOutcome,
} from './idle';
import { onlineManager } from '@tanstack/react-query';
import { queryClient } from './query-client';
import { branchStep } from './branch-step';
import {
  canSetUpOrganisation,
  refreshDelay,
  type BranchLabel,
  type BranchOption,
  type MenuResponse,
} from './menu';
import { clearRecent } from './recent';
import {
  BRANCH_HEADER,
  clearTabBranch,
  readTabBranch,
  withTabBranch,
  writeTabBranch,
} from './tab-branch';
import { clearTabStarted } from './tab-start';

export type SignedOutReason = 'timed-out' | 'elsewhere';

/**
 * `locked` is a session that idled out with "Keep me logged in" and has no menu yet, as after a
 * reload. A session that locks while the app is open stays `ready` with `locked` set, so the
 * screens, and any unsaved input, stay mounted under the lock.
 */
type Status =
  | { kind: 'loading' }
  | { kind: 'signed-out'; reason: SignedOutReason | null }
  | { kind: 'locked' }
  | { kind: 'ready'; menu: MenuResponse }
  /** Several branches and no default: the tab waits for the person to choose one. */
  | { kind: 'choose-branch'; menu: MenuResponse; chooser: BranchChooser }
  /** No branch to work in: the person sees why, and may ask for one. */
  | { kind: 'no-branch'; menu: MenuResponse; noBranch: NoBranchView };

/** `GET /auth/branch-access`, as far as the page reads it. */
export interface BranchAccessData {
  state: 'never-assigned' | 'withdrawn' | 'waiting' | 'declined' | 'approved';
  lostBranch: { id: string; code: string; name: string } | null;
  request: {
    id: string;
    branchText: string;
    note: string | null;
    status: 'waiting' | 'declined' | 'approved';
    sentAt: string;
    answeredAt: string | null;
    deskNote: string | null;
    branch: {
      id: string;
      code: string;
      name: string;
      division: { id: string; name: string } | null;
    } | null;
  } | null;
}

/** The no-branch page's state. */
export interface NoBranchView {
  access: BranchAccessData;
  sending: boolean;
  /** The last send did not reach the server. */
  sendFailed: boolean;
  /** Refusals the API gave, by field: the catalogue key's last part. */
  fieldErrors: { branchText?: string; note?: string };
  checking: boolean;
  opening: boolean;
}

/** The branch step's state, for the "Choose a branch" page. */
export interface BranchChooser {
  branches: readonly BranchOption[];
  /** The branch being opened. */
  opening: string | null;
  /** A branch taken off the list while the page was open. */
  lost: { name: string } | null;
  /** The last open did not finish for another reason. */
  failed: boolean;
}

/** `WRITE-001` on `password` is a wrong (or throttled) password; it never ends the session. */
export type UnlockResult =
  | { ok: true }
  | { ok: false; kind: 'wrong' | 'busy' }
  | { ok: false; kind: 'failed'; code: string | null };

export type StayResult = { ok: true } | { ok: false; code: string | null };

const BEAT_KEY = 'loomtiq.session.beat';
/** How long to wait before asking again when the server still says active past the limit. */
const RECHECK_MS = 5_000;

interface SessionValue {
  status: Status['kind'];
  /** Why the session ended, for the sign-in page. Null after a plain sign-out or none at all. */
  signedOutReason: SignedOutReason | null;
  menu: MenuResponse | null;
  /** The session is locked: the lock screen covers the shell until `unlock` succeeds. */
  locked: boolean;
  /** The idle clock, once `GET /auth/session` has answered. */
  idle: { clock: IdleClock; phase: IdlePhase } | null;
  /** "Stay signed in": one heartbeat. */
  stay: () => Promise<StayResult>;
  unlock: (password: string) => Promise<UnlockResult>;
  switchFailure: { code: string | null } | null;
  dirty: boolean;
  /**
   * A form says whether it holds unsaved changes. A form that can save itself from the shell passes
   * `save`, which resolves `true` once saved; the switch guard then offers "Save and switch".
   */
  setDirty: (dirty: boolean, save?: () => Promise<boolean>) => void;
  /** The dirty form's save, when it gave one. */
  saveDirty: (() => Promise<boolean>) | undefined;
  setOrganisationName: (name: string) => void;
  /** Moves this tab to another branch: the menu is read for it first, and only then kept. */
  switchBranch: (branchId: string) => Promise<void>;
  /** The tab is reading the menu for another branch. */
  switching: boolean;
  /**
   * The last switch, for the "Now in" toast and its Undo. `lostId` is set when the tab's branch left
   * the user's scope and the tab fell back to the default: there is nothing to undo then.
   */
  switched: { key: number; fromId: string | null; toId: string; lostId?: string } | null;
  /** Branches refused (`AUTH-006`) when this tab tried to switch to them. */
  goneBranchIds: readonly string[];
  /** Set while the tab waits for the person to choose a branch after sign-in. */
  chooser: (BranchChooser & { employee: { name: string; code: string } }) | null;
  /** Opens the chosen branch in this tab. */
  chooseBranch: (branchId: string) => Promise<void>;
  /** Set while the person has no branch to work in. */
  noBranch: (NoBranchView & { employee: { name: string; code: string } }) | null;
  /** Sends the person's request for branch access. */
  requestBranchAccess: (values: { branchText: string; note: string }) => Promise<void>;
  /** Reads the branches and the request again; a branch now in reach is opened or offered. */
  checkBranchAccess: () => Promise<void>;
  /** Opens the branch an approved request assigned. */
  openAssignedBranch: (branchId: string) => Promise<void>;
  clearForSignOut: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

/** Every call carries the tab's branch, unless it names one itself. */
function request(path: string, init?: RequestInit): Promise<Response> {
  return withTabBranch(fetch)(path, { ...init, credentials: 'same-origin' });
}

/**
 * A session call (menu, session check, heartbeat, refresh, unlock). An `AUTH-006` there can only be
 * the tab's branch, which has left the user's scope: the stored branch is dropped and the call is
 * sent once more without it, so the API falls back to the default branch.
 */
async function sessionRequest(
  path: string,
  init?: RequestInit,
  onDropped?: (branchId: string) => void,
): Promise<Response> {
  // The branch this call carried: another call refused at the same time may clear it first.
  const sent = readTabBranch();
  const response = await request(path, init);
  if (response.status !== 403 || sent === null) {
    return response;
  }
  if ((await readCode(response.clone())) !== 'AUTH-006') {
    return response;
  }
  if (readTabBranch() === sent) {
    clearTabBranch();
    onDropped?.(sent);
  }
  return request(path, init);
}

/** `GET /auth/branches`: the branches the user may work in. A failure keeps the menu's list. */
async function readBranches(): Promise<readonly BranchOption[] | undefined> {
  try {
    const response = await request('/auth/branches');
    if (!response.ok) {
      return undefined;
    }
    const body = (await response.json()) as { data?: unknown };
    return Array.isArray(body.data) ? body.data.filter(isBranchOption) : undefined;
  } catch {
    return undefined;
  }
}

const accessStates = ['never-assigned', 'withdrawn', 'waiting', 'declined', 'approved'];

/** `GET /auth/branch-access`. A failure, or a body that is not one, is `undefined`. */
async function readBranchAccess(): Promise<BranchAccessData | undefined> {
  try {
    const response = await request('/auth/branch-access');
    if (!response.ok) {
      return undefined;
    }
    const body = (await response.json()) as { data?: unknown };
    return isBranchAccess(body.data) ? body.data : undefined;
  } catch {
    return undefined;
  }
}

function isBranchAccess(value: unknown): value is BranchAccessData {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const access = value as Record<string, unknown>;
  return (
    typeof access.state === 'string' &&
    accessStates.includes(access.state) &&
    (access.request === null || typeof access.request === 'object') &&
    (access.lostBranch === null || typeof access.lostBranch === 'object')
  );
}

/** `fields` of a `WRITE-001`, by field, as the last part of each catalogue key. */
async function readFieldErrors(response: Response): Promise<NoBranchView['fieldErrors']> {
  try {
    const body = (await response.json()) as { fields?: unknown };
    const found: NoBranchView['fieldErrors'] = {};
    for (const item of Array.isArray(body.fields) ? body.fields : []) {
      const entry = item as { field?: unknown; message?: unknown };
      if (
        (entry.field === 'branchText' || entry.field === 'note') &&
        typeof entry.message === 'string'
      ) {
        found[entry.field] = entry.message.split('.').at(-1);
      }
    }
    return found;
  } catch {
    return {};
  }
}

function isBranchOption(row: unknown): row is BranchOption {
  if (typeof row !== 'object' || row === null) {
    return false;
  }
  const branch = row as Record<string, unknown>;
  return (
    typeof branch.id === 'string' &&
    typeof branch.code === 'string' &&
    typeof branch.name === 'string' &&
    typeof branch.isDefault === 'boolean' &&
    isDivision(branch.division)
  );
}

/** The division on a branch row: null, or an id and a name. */
function isDivision(value: unknown): boolean {
  if (value === null) {
    return true;
  }
  if (typeof value !== 'object') {
    return false;
  }
  const division = value as Record<string, unknown>;
  return typeof division.id === 'string' && typeof division.name === 'string';
}

/** The tab stays on the branch the API answered for, so a later default never moves it. */
function pinTab(menu: MenuResponse): void {
  if (menu.activeBranchId) {
    writeTabBranch(menu.activeBranchId);
  } else {
    clearTabBranch();
  }
}

/** Any signed-in user can read the label. A failure leaves the switcher on today's labels. */
async function readOrganisationName(): Promise<string | null> {
  try {
    const response = await request('/master-data/organisation/label');
    if (!response.ok) {
      return null;
    }
    const body = (await response.json()) as { data?: { name?: unknown } };
    return typeof body.data?.name === 'string' ? body.data.name : null;
  } catch {
    return null;
  }
}

/** Any signed-in user can read the names of their own branches. A failure leaves the ids showing. */
async function readBranchLabels(): Promise<readonly BranchLabel[] | undefined> {
  try {
    const response = await request('/master-data/organisation/branch-labels');
    if (!response.ok) {
      return undefined;
    }
    const body = (await response.json()) as { data?: { branches?: unknown } };
    const rows = body.data?.branches;
    return Array.isArray(rows) ? rows.filter(isBranchLabel) : undefined;
  } catch {
    return undefined;
  }
}

function isBranchLabel(row: unknown): row is BranchLabel {
  if (typeof row !== 'object' || row === null) {
    return false;
  }
  const label = row as Record<string, unknown>;
  return (
    typeof label.id === 'string' &&
    typeof label.code === 'string' &&
    typeof label.name === 'string' &&
    typeof label.companyName === 'string'
  );
}

/** The last heartbeat any tab sent, when it is recent enough to still count on the server. */
function storedBeat(now: number, idleLimitSeconds: number): number | null {
  try {
    const at = Number(localStorage.getItem(BEAT_KEY));
    return at > 0 && at <= now && now - at < idleLimitSeconds * 1000 ? at : null;
  } catch {
    return null;
  }
}

function shareBeat(at: number): void {
  try {
    localStorage.setItem(BEAT_KEY, String(at));
  } catch {
    // Another tab then learns of the beat at its next session check.
  }
}

async function readCode(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { code?: unknown };
    if (typeof body.code === 'string' && body.code !== '') {
      return body.code;
    }
  } catch {
    return null;
  }
  return null;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>({ kind: 'loading' });
  const [switchFailure, setSwitchFailure] = useState<{ code: string | null } | null>(null);
  const [dirty, setDirtyState] = useState(false);
  // A ref: the save is a callback, and a state setter would call it as an updater.
  const save = useRef<(() => Promise<boolean>) | null>(null);
  const [canSave, setCanSave] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [switched, setSwitched] = useState<SessionValue['switched']>(null);
  const [goneBranchIds, setGoneBranchIds] = useState<readonly string[]>([]);
  // Bumped when a session call dropped the tab's branch, so the menu is read again for the default.
  const [dropped, setDropped] = useState(0);
  const lost = useRef<string | null>(null);
  const onDropped = (branchId: string) => {
    lost.current = branchId;
    setDropped((count) => count + 1);
  };
  // Stable, as the state setter it replaces was: pages list it in their effects.
  const setDirty = useCallback((next: boolean, saveDirty?: () => Promise<boolean>): void => {
    save.current = next ? (saveDirty ?? null) : null;
    setCanSave(next && saveDirty !== undefined);
    setDirtyState(next);
  }, []);
  const [locked, setLocked] = useState(false);
  const [clock, setClock] = useState<IdleClock | null>(null);
  const [phase, setPhase] = useState<IdlePhase>('active');
  const lastSent = useRef(0);

  /** Sends the user where a failed session call says. */
  function end(outcome: SessionOutcome): void {
    if (outcome === 'locked') {
      setLocked(true);
      setStatus((current) => (current.kind === 'ready' ? current : { kind: 'locked' }));
      return;
    }
    queryClient.clear();
    // A session that ended any way leaves no recent items behind on a shared browser.
    clearRecent();
    setLocked(false);
    setClock(null);
    setStatus({ kind: 'signed-out', reason: outcome === 'signed-out' ? null : outcome });
  }

  /** Keeps the tab on the menu's branch, reads the names the shell shows, and opens the shell. */
  async function enter(menu: MenuResponse, stale: () => boolean = () => false): Promise<void> {
    pinTab(menu);
    const [organisationName, branchLabels, branchOptions] = await Promise.all([
      readOrganisationName(),
      readBranchLabels(),
      readBranches(),
    ]);
    if (stale()) {
      return;
    }
    setStatus({
      kind: 'ready',
      menu: { ...menu, organisationName, branchLabels, branchOptions },
    });
  }

  function updateChooser(patch: Partial<BranchChooser>): void {
    setStatus((current) =>
      current.kind === 'choose-branch'
        ? { ...current, chooser: { ...current.chooser, ...patch } }
        : current,
    );
  }

  /**
   * A person whose list of branches is empty sees the no-branch page. `options` is the
   * list already read, if any. False when the page does not apply: they have a branch, they can set
   * up the organisation (a new customer's owner must reach Companies and Branches), or a read
   * failed (the shell then opens as before).
   */
  async function showNoBranch(
    menu: MenuResponse,
    options: readonly BranchOption[] | undefined,
  ): Promise<boolean> {
    if (canSetUpOrganisation(menu)) {
      return false;
    }
    const list = options ?? (await readBranches());
    if (!list || list.length > 0) {
      return false;
    }
    const access = await readBranchAccess();
    if (!access) {
      return false;
    }
    clearTabBranch();
    setStatus({
      kind: 'no-branch',
      menu,
      noBranch: {
        access,
        sending: false,
        sendFailed: false,
        fieldErrors: {},
        checking: false,
        opening: false,
      },
    });
    return true;
  }

  function updateNoBranch(patch: Partial<NoBranchView>): void {
    setStatus((current) =>
      current.kind === 'no-branch'
        ? { ...current, noBranch: { ...current.noBranch, ...patch } }
        : current,
    );
  }

  async function requestBranchAccess(values: { branchText: string; note: string }): Promise<void> {
    if (status.kind !== 'no-branch' || status.noBranch.sending) {
      return;
    }
    updateNoBranch({ sending: true, sendFailed: false, fieldErrors: {} });
    let response: Response;
    try {
      response = await request('/auth/branch-access/requests', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ branchText: values.branchText, note: values.note || null }),
      });
    } catch {
      updateNoBranch({ sending: false, sendFailed: true });
      return;
    }
    if (response.ok) {
      const body = (await response.json().catch(() => null)) as { data?: unknown } | null;
      if (isBranchAccess(body?.data)) {
        updateNoBranch({ access: body.data, sending: false });
        return;
      }
      updateNoBranch({ sending: false, sendFailed: true });
      return;
    }
    if (response.status === 400) {
      updateNoBranch({ sending: false, fieldErrors: await readFieldErrors(response) });
      return;
    }
    if (response.status === 401 || response.status === 403) {
      end(outcomeOf(await readCode(response)));
      return;
    }
    updateNoBranch({ sending: false, sendFailed: true });
  }

  async function checkBranchAccess(): Promise<void> {
    if (status.kind !== 'no-branch' || status.noBranch.checking) {
      return;
    }
    const menu = status.menu;
    updateNoBranch({ checking: true });
    const [list, access] = await Promise.all([readBranches(), readBranchAccess()]);
    const assigned =
      access?.state === 'approved' &&
      list?.some((branch) => branch.id === access.request?.branch?.id) === true;
    if (list && list.length > 0 && !assigned) {
      // A branch came in another way (an administrator assigned it): go in as after sign-in.
      const step = branchStep(list);
      if (step.kind === 'choose') {
        setStatus({
          kind: 'choose-branch',
          menu,
          chooser: { branches: list, opening: null, lost: null, failed: false },
        });
        return;
      }
      await openBranch(step.branchId);
      return;
    }
    updateNoBranch({ checking: false, ...(access ? { access } : {}) });
  }

  async function openAssignedBranch(branchId: string): Promise<void> {
    if (status.kind !== 'no-branch' || status.noBranch.opening) {
      return;
    }
    updateNoBranch({ opening: true });
    await openBranch(branchId);
  }

  /** Reads the menu for `branchId` (or the default) and opens the shell, or goes back to the page. */
  async function openBranch(branchId: string | null): Promise<void> {
    if (branchId) {
      writeTabBranch(branchId);
    }
    let response: Response;
    try {
      response = await request('/auth/menu');
    } catch {
      clearTabBranch();
      updateNoBranch({ checking: false, opening: false });
      return;
    }
    if (response.ok) {
      await enter((await response.json()) as MenuResponse);
      return;
    }
    clearTabBranch();
    const code = await readCode(response);
    if (response.status === 401 || (response.status === 403 && code !== 'AUTH-006')) {
      end(outcomeOf(code));
      return;
    }
    // The branch went again before it opened: read the page's state afresh.
    const access = await readBranchAccess();
    updateNoBranch({ checking: false, opening: false, ...(access ? { access } : {}) });
  }

  /**
   * Opens the chosen branch in this tab: the menu is read for it, and the tab keeps it only once the
   * API accepts it. A branch taken away meanwhile (`AUTH-006`) is named, and the list read again.
   */
  async function chooseBranch(branchId: string): Promise<void> {
    if (status.kind !== 'choose-branch' || status.chooser.opening) {
      return;
    }
    const before = status.chooser.branches;
    updateChooser({ opening: branchId, failed: false, lost: null });
    writeTabBranch(branchId);
    let response: Response;
    try {
      response = await request('/auth/menu');
    } catch {
      clearTabBranch();
      updateChooser({ opening: null, failed: true });
      return;
    }
    if (response.ok) {
      await enter((await response.json()) as MenuResponse);
      return;
    }
    clearTabBranch();
    const code = await readCode(response);
    if (response.status === 403 && code === 'AUTH-006') {
      const name = before.find((branch) => branch.id === branchId)?.name ?? '';
      const after = (await readBranches()) ?? before.filter((branch) => branch.id !== branchId);
      if (after.length === 0) {
        // Nothing left to choose: the no-branch page, as for a person who signs in with none.
        const fallback = await sessionRequest('/auth/menu');
        if (fallback.ok) {
          const menu = (await fallback.json()) as MenuResponse;
          if (!(await showNoBranch(menu, after))) {
            await enter(menu);
          }
        } else {
          end(outcomeOf(await readCode(fallback)));
        }
        return;
      }
      updateChooser({ branches: after, opening: null, lost: { name } });
      return;
    }
    if (response.status === 401 || response.status === 403) {
      end(outcomeOf(code));
      return;
    }
    updateChooser({ opening: null, failed: true });
  }

  /** Reads `GET /auth/session`. Not activity: it never moves the idle clock. */
  async function check(): Promise<'active' | 'ended' | 'unknown'> {
    let response: Response;
    try {
      response = await sessionRequest('/auth/session', undefined, onDropped);
    } catch {
      return 'unknown';
    }
    if (!response.ok) {
      end(outcomeOf(await readCode(response)));
      return 'ended';
    }
    const view = readSessionView(await response.json().catch(() => null));
    if (!view) {
      return 'unknown';
    }
    const absoluteExpiresAt = Date.parse(view.absoluteExpiresAt);
    // The same values keep the same object, so the schedule is not restarted by a check.
    setClock((current) =>
      current &&
      current.warnAtSeconds === view.warnAtSeconds &&
      current.idleLimitSeconds === view.idleLimitSeconds &&
      current.absoluteExpiresAt === absoluteExpiresAt
        ? current
        : {
            // After a reload the server still counts from the last beat, so the warning must too.
            lastBeat:
              current?.lastBeat ?? storedBeat(Date.now(), view.idleLimitSeconds) ?? Date.now(),
            warnAtSeconds: view.warnAtSeconds,
            idleLimitSeconds: view.idleLimitSeconds,
            absoluteExpiresAt,
          },
    );
    if (view.state === 'locked') {
      end('locked');
      return 'ended';
    }
    if (view.state === 'expired') {
      end('timed-out');
      return 'ended';
    }
    return 'active';
  }

  /** One heartbeat. The idle clock moves only when the server accepts it. */
  async function beat(): Promise<StayResult> {
    const sentAt = Date.now();
    lastSent.current = sentAt;
    let response: Response;
    try {
      response = await sessionRequest('/auth/session/activity', { method: 'POST' }, onDropped);
    } catch {
      return { ok: false, code: null };
    }
    if (!response.ok) {
      const code = await readCode(response);
      end(outcomeOf(code));
      return { ok: false, code };
    }
    shareBeat(sentAt);
    setClock((current) => (current ? { ...current, lastBeat: sentAt } : current));
    setPhase('active');
    return { ok: true };
  }

  // The effects below read the session with the latest state, without restarting when it changes.
  const recheck = useEffectEvent(() => check());
  const sendBeat = useEffectEvent(() => beat());
  const forgetUnsaved = useEffectEvent(() => {
    setDirty(false);
  });
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // A tab with no branch of its own decides first: one branch, the default, or a choice.
      const fresh = readTabBranch() === null;
      const options = fresh ? await readBranches() : undefined;
      const step = fresh ? branchStep(options) : null;
      if (cancelled) {
        return;
      }
      if (step?.kind === 'go' && step.branchId) {
        writeTabBranch(step.branchId);
      }
      // A stored branch the user no longer reaches falls back to the default here.
      const response = await sessionRequest('/auth/menu');
      if (cancelled) {
        return;
      }
      if (!response.ok) {
        const outcome = outcomeOf(await readCode(response));
        if (!cancelled) {
          end(outcome);
          if (outcome === 'locked') {
            // A reload while locked: the session view says how long the idle limit is.
            void recheck();
          }
        }
        return;
      }
      const menu = (await response.json()) as MenuResponse;
      if (menu.activeBranchId === null && (await showNoBranch(menu, options))) {
        return;
      }
      if (step?.kind === 'choose' && options) {
        // The menu read only names the person here: nothing is pinned until they choose.
        setStatus({
          kind: 'choose-branch',
          menu,
          chooser: { branches: options, opening: null, lost: null, failed: false },
        });
        return;
      }
      await enter(menu, () => cancelled);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (status.kind !== 'ready') {
      return;
    }
    let cancelled = false;
    let timer = 0;
    const refresh = async () => {
      const response = await sessionRequest('/auth/refresh', { method: 'POST' }, onDropped);
      if (cancelled) {
        return;
      }
      if (!response.ok) {
        end(outcomeOf(await readCode(response)));
        return;
      }
      const body = (await response.json()) as { accessExpiresAt?: string | null };
      setStatus((current) => {
        if (current.kind !== 'ready') {
          return current;
        }
        return {
          kind: 'ready',
          menu: { ...current.menu, accessExpiresAt: body.accessExpiresAt ?? null },
        };
      });
    };
    const delay = refreshDelay(status.menu.accessExpiresAt, Date.now());
    if (delay !== null) {
      timer = window.setTimeout(() => {
        void refresh();
      }, delay);
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refresh();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [status]);

  const ready = status.kind === 'ready';
  const anyLock = locked || status.kind === 'locked';

  // A locked session answers every data call with AUTH-011. Paused, queries wait for the unlock
  // instead of failing, so no screen swaps its form for an error under the lock.
  useEffect(() => {
    onlineManager.setOnline(!anyLock);
    return () => onlineManager.setOnline(true);
  }, [anyLock]);

  // The idle clock starts when the app is ready and stops while it is locked.
  useEffect(() => {
    if (!ready || locked) {
      return;
    }
    void recheck();
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void recheck();
      }
    };
    const onStorage = (event: StorageEvent) => {
      const at = event.key === BEAT_KEY ? Number(event.newValue) : 0;
      if (at > 0) {
        setClock((current) =>
          current && at > current.lastBeat ? { ...current, lastBeat: at } : current,
        );
        setPhase('active');
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('storage', onStorage);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('storage', onStorage);
    };
  }, [ready, locked]);

  // Real activity sends a heartbeat, at most every `beatEveryMs`. While the warning shows, only
  // "Stay signed in" counts, so a stray mouse move does not hide it.
  useEffect(() => {
    if (!clock || locked || phase !== 'active') {
      return;
    }
    const every = beatEveryMs(clock.warnAtSeconds);
    const onActivity = () => {
      if (Date.now() - lastSent.current >= every) {
        void sendBeat();
      }
    };
    const events = ['keydown', 'pointerdown', 'wheel', 'touchstart'] as const;
    for (const name of events) {
      window.addEventListener(name, onActivity, { passive: true });
    }
    return () => {
      for (const name of events) {
        window.removeEventListener(name, onActivity);
      }
    };
  }, [clock, locked, phase]);

  // Moves the phase on at the warning time and the limit. Past the limit the server decides.
  useEffect(() => {
    if (!clock || locked) {
      return;
    }
    let timer = 0;
    const tick = () => {
      const now = Date.now();
      const next = idlePhase(clock, now);
      setPhase(next);
      if (next === 'over') {
        void recheck().then((result) => {
          if (result !== 'ended') {
            timer = window.setTimeout(tick, RECHECK_MS);
          }
        });
        return;
      }
      timer = window.setTimeout(tick, Math.max(nextCheckInMs(clock, now), 0));
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [clock, locked]);

  useEffect(() => {
    if (!dirty) {
      return;
    }
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  // A session call dropped the tab's branch: read the menu for the default branch and stay on it.
  useEffect(() => {
    if (dropped === 0) {
      return;
    }
    let cancelled = false;
    void (async () => {
      const response = await sessionRequest('/auth/menu');
      if (cancelled) {
        return;
      }
      if (!response.ok) {
        end(outcomeOf(await readCode(response)));
        return;
      }
      const menu = (await response.json()) as MenuResponse;
      pinTab(menu);
      await queryClient.cancelQueries();
      queryClient.clear();
      // The page remounts on the default branch, so its unsaved changes go with it.
      forgetUnsaved();
      setStatus((current) => ({ kind: 'ready', menu: keepLabels(menu, current) }));
      // The move is never silent: the toast says the branch went and where the tab is now.
      const lostId = lost.current;
      if (lostId && menu.activeBranchId && lostId !== menu.activeBranchId) {
        setSwitched((last) => ({
          key: (last?.key ?? 0) + 1,
          fromId: null,
          toId: menu.activeBranchId ?? '',
          lostId,
        }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [dropped]);

  /** The names read once at load, kept over a menu read for another branch. */
  function keepLabels(menu: MenuResponse, current: Status): MenuResponse {
    const before = current.kind === 'ready' ? current.menu : null;
    return {
      ...menu,
      organisationName: menu.organisationName ?? before?.organisationName ?? null,
      branchLabels: menu.branchLabels ?? before?.branchLabels,
      branchOptions: menu.branchOptions ?? before?.branchOptions,
    };
  }

  async function switchBranch(branchId: string): Promise<void> {
    const fromId = status.kind === 'ready' ? status.menu.activeBranchId : null;
    setSwitching(true);
    setSwitchFailure(null);
    let response: Response;
    try {
      // The menu is read for the new branch before the tab keeps it, so no other call goes out
      // on a branch the API has not accepted.
      response = await request('/auth/menu', { headers: { [BRANCH_HEADER]: branchId } });
    } catch {
      setSwitching(false);
      setSwitchFailure({ code: null });
      return;
    }
    if (!response.ok) {
      const code = await readCode(response);
      setSwitching(false);
      if (code === 'AUTH-006') {
        setGoneBranchIds((ids) => (ids.includes(branchId) ? ids : [...ids, branchId]));
      }
      setSwitchFailure({ code });
      return;
    }
    let menu: MenuResponse;
    try {
      // The body is the menu itself. `{ data }` stays inside the write pipeline.
      menu = (await response.json()) as MenuResponse;
    } catch {
      setSwitching(false);
      setSwitchFailure({ code: null });
      return;
    }
    await queryClient.cancelQueries();
    queryClient.clear();
    pinTab(menu);
    // The page remounts on the new branch; a form that was dirty was saved or discarded first.
    setDirty(false);
    setStatus((current) => ({ kind: 'ready', menu: keepLabels(menu, current) }));
    setSwitching(false);
    setSwitched((last) => ({
      key: (last?.key ?? 0) + 1,
      fromId,
      toId: menu.activeBranchId ?? branchId,
    }));
  }

  function setOrganisationName(name: string): void {
    setStatus((current) => {
      if (current.kind !== 'ready') {
        return current;
      }
      return { kind: 'ready', menu: { ...current.menu, organisationName: name } };
    });
  }

  async function unlock(password: string): Promise<UnlockResult> {
    let response: Response;
    try {
      response = await sessionRequest(
        '/auth/session/unlock',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ password }),
        },
        onDropped,
      );
    } catch {
      return { ok: false, kind: 'failed', code: null };
    }
    if (response.status === 503) {
      return { ok: false, kind: 'busy' };
    }
    if (!response.ok) {
      const code = await readCode(response);
      if (code === 'WRITE-001') {
        return { ok: false, kind: 'wrong' };
      }
      const outcome = outcomeOf(code);
      if (outcome !== 'locked' && outcome !== 'signed-out') {
        end(outcome);
      }
      return { ok: false, kind: 'failed', code };
    }
    const menu = (await response.json()) as MenuResponse;
    // Unlocked after a reload: the labels were never read.
    const labels =
      status.kind === 'ready'
        ? null
        : await Promise.all([readOrganisationName(), readBranchLabels(), readBranches()]);
    const now = Date.now();
    shareBeat(now);
    lastSent.current = now;
    setLocked(false);
    setPhase('active');
    setClock((current) => (current ? { ...current, lastBeat: now } : current));
    setStatus((current) => ({
      kind: 'ready',
      menu: {
        ...menu,
        organisationName:
          current.kind === 'ready' ? current.menu.organisationName : (labels?.[0] ?? null),
        branchLabels: current.kind === 'ready' ? current.menu.branchLabels : labels?.[1],
        branchOptions: current.kind === 'ready' ? current.menu.branchOptions : labels?.[2],
      },
    }));
    return { ok: true };
  }

  const value: SessionValue = {
    status: status.kind,
    signedOutReason: status.kind === 'signed-out' ? status.reason : null,
    locked: locked || status.kind === 'locked',
    idle: clock ? { clock, phase } : null,
    stay: beat,
    unlock,
    menu: status.kind === 'ready' ? status.menu : null,
    switchFailure,
    dirty,
    setDirty,
    saveDirty: canSave ? () => save.current?.() ?? Promise.resolve(false) : undefined,
    setOrganisationName,
    switchBranch,
    switching,
    switched,
    goneBranchIds,
    chooser:
      status.kind === 'choose-branch'
        ? {
            ...status.chooser,
            employee: {
              name: status.menu.user.displayName ?? status.menu.user.loginId,
              code: status.menu.user.loginId,
            },
          }
        : null,
    chooseBranch,
    noBranch:
      status.kind === 'no-branch'
        ? {
            ...status.noBranch,
            employee: {
              name: status.menu.user.displayName ?? status.menu.user.loginId,
              code: status.menu.user.loginId,
            },
          }
        : null,
    requestBranchAccess,
    checkBranchAccess,
    openAssignedBranch,
    clearForSignOut: () => {
      queryClient.clear();
      clearTabStarted();
      clearRecent();
    },
  };

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) {
    throw new Error('SessionProvider is missing.');
  }
  return value;
}
