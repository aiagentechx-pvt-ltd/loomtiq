import { pushTokensForUsers, usersHoldingPermissionAtBranch } from '@loomtiq/access';
import { en, translatedCatalogues, type MessageKey } from '@loomtiq/i18n';
import {
  createNotifier,
  InMemoryConsentStore,
  InMemoryIdempotencyStore,
  type ChannelProvider,
  type SendRequest,
  type SendResult,
  type Template,
  type TemplateRepository,
} from '@loomtiq/notify';
import { businessToday, companyIdOfBranch, unitPathAsOfTx } from '@loomtiq/org';
import { withScopedTransaction } from '@loomtiq/tenancy';
import type { AppDatabase } from '@loomtiq/db';
import type { SystemEnv } from '../system/system-caller';

/** The audit and session actor id of floor push reads. Never change it. */
export const FLOOR_PUSH_ACTOR_ID = '019e0000-0000-7000-8000-0000000e2202';

/** The notify message type of every floor push; its route sends through the push channel only. */
export const FLOOR_PUSH_MESSAGE_TYPE = 'floor_push';

/** notify's name for the key-value payload a tap reads (`screen`). */
export const PUSH_PAYLOAD_FIELD = 'data';

/** One business event that the people who act on it at a branch should hear about. */
export interface FloorPushEvent {
  readonly tenantId: string;
  readonly branchId: string;
  /** Who must act: every active holder of this permission at the branch. */
  readonly permissionKey: string;
  /** Names the message: its text is `push.<eventKey>.title` and `.body` in the catalogue. */
  readonly eventKey: string;
  /** The event's own id, so a repeated call sends nothing new. */
  readonly eventId: string;
  readonly variables: Readonly<Record<string, string>>;
  /** The app screen a tap opens. */
  readonly screen: string;
}

export interface FloorPushDeps {
  readonly notifier: { send: (request: SendRequest) => Promise<SendResult> };
  /** The registered device tokens of each person who acts on the event, by person. */
  readonly recipients: (event: FloorPushEvent) => Promise<ReadonlyMap<string, string[]>>;
}

/**
 * Sends one push to each registered device of the people who hold the event's permission at its
 * branch. A person with no registered device gets nothing. A missing message text is a mistake in
 * the code, so it throws and names the text; delivery problems do not throw (notify retries).
 */
export async function sendFloorPush(deps: FloorPushDeps, event: FloorPushEvent): Promise<void> {
  const tokensByUser = await deps.recipients(event);
  for (const [userId, pushTokens] of tokensByUser) {
    const result = await deps.notifier.send({
      tenantId: event.tenantId,
      idempotencyKey: `${event.eventKey}:${event.eventId}:${userId}`,
      messageType: FLOOR_PUSH_MESSAGE_TYPE,
      recipient: { id: userId, pushTokens },
      templateKey: `push.${event.eventKey}`,
      variables: { ...event.variables },
      [PUSH_PAYLOAD_FIELD]: { screen: event.screen },
    });
    refuseMissingText(event.eventKey, result);
  }
}

/** The organisation reads that place a branch in its unit tree, inside one transaction. */
export interface BranchTreeReads {
  readonly businessToday: (branchId: string, at: Date) => Promise<string>;
  readonly unitPath: (
    branchId: string,
    asOf: string,
  ) => Promise<readonly { readonly id: string }[]>;
}

/** The organisation module's reads, inside the push's system transaction. */
export function orgTreeReads(tx: AppDatabase): BranchTreeReads {
  return {
    businessToday: (branchId, at) => businessToday(tx, branchId, at),
    unitPath: (branchId, asOf) => unitPathAsOfTx(tx, branchId, asOf),
  };
}

/**
 * The org units a branch sits under on its own business date at `at`, from its parent up to the
 * root. The scope resolver judges unit assignments on the same date (ADR-0017 decision 3).
 */
export async function unitIdsAboveBranch(
  branch: { readonly branchId: string; readonly at: Date },
  reads: BranchTreeReads,
): Promise<string[]> {
  const asOf = await reads.businessToday(branch.branchId, branch.at);
  const path = await reads.unitPath(branch.branchId, asOf);
  return path.filter((node) => node.id !== branch.branchId).map((node) => node.id);
}

/**
 * The holders of the event's permission at its branch, and their device tokens, read as the
 * system. A unit assignment counts when the branch sits under that unit on the branch's business
 * date today, as the scope resolver judges it (ADR-0017 decision 3).
 */
async function recipientsOf(
  env: SystemEnv,
  event: FloorPushEvent,
  clock: () => Date,
): Promise<Map<string, string[]>> {
  const auth = {
    tenantId: event.tenantId,
    userId: FLOOR_PUSH_ACTOR_ID,
    assignment: { level: 'corporate' as const },
  };
  const tokens = await withScopedTransaction(env.db, auth, env.resolver, async (tx) => {
    const companyId = await companyIdOfBranch(tx, event.branchId);
    const unitIds = await unitIdsAboveBranch(
      { branchId: event.branchId, at: clock() },
      orgTreeReads(tx),
    );
    const userIds = await usersHoldingPermissionAtBranch(tx, event.permissionKey, {
      branchId: event.branchId,
      companyId,
      unitIds,
    });
    return userIds.length === 0 ? [] : pushTokensForUsers(tx, userIds);
  });
  const byUser = new Map<string, string[]>();
  for (const { userId, token } of tokens) {
    byUser.set(userId, [...(byUser.get(userId) ?? []), token]);
  }
  return byUser;
}

function refuseMissingText(eventKey: string, result: SendResult): void {
  for (const attempt of result.attempts) {
    const reason = attempt.status === 'skipped' ? (attempt.reason ?? '') : '';
    if (reason === 'no_template' || reason.startsWith('template_variable_missing:')) {
      throw new Error(`Floor push ${eventKey}: ${reason} (push.${eventKey}.title and .body).`);
    }
  }
}

function isMessageKey(key: string): key is MessageKey {
  return key in en;
}

/** `{name}` in the catalogue is `{{name}}` in a notify template. */
function asTemplateText(text: string): string {
  return text.replace(/\{(\w+)\}/g, '{{$1}}');
}

/**
 * Push message texts from the translation catalogue, the same for every tenant: `push.<event>`
 * reads `push.<event>.title` and `.body` in the person's language, English when that language
 * lacks them.
 */
const catalogueTemplates: TemplateRepository = {
  find(...request): Promise<Template | null> {
    const [tenantId, key, language, channel] = request;
    const titleKey = `${key}.title`;
    const bodyKey = `${key}.body`;
    if (channel !== 'push' || !isMessageKey(titleKey) || !isMessageKey(bodyKey)) {
      return Promise.resolve(null);
    }
    const catalogue = translatedCatalogues[language];
    return Promise.resolve({
      tenantId,
      key,
      language,
      channel,
      subject: asTemplateText(catalogue?.[titleKey] ?? en[titleKey]),
      body: asTemplateText(catalogue?.[bodyKey] ?? en[bodyKey]),
    });
  },
};

/**
 * The floor push of the API host: notify with the push channel only, texts from the catalogue,
 * and an in-process idempotency store (a repeated event in this process sends nothing new; push
 * is best-effort, the floor worklists stay the record).
 */
export function createFloorPush(
  env: SystemEnv,
  pushProvider: ChannelProvider,
  clock: () => Date,
): (event: FloorPushEvent) => Promise<void> {
  const notifier = createNotifier({
    providers: { push: pushProvider },
    templates: catalogueTemplates,
    consent: new InMemoryConsentStore(),
    idempotency: new InMemoryIdempotencyStore(),
    routes: { [FLOOR_PUSH_MESSAGE_TYPE]: { channels: ['push'] } },
  });
  return (event) =>
    sendFloorPush({ notifier, recipients: (pushed) => recipientsOf(env, pushed, clock) }, event);
}
