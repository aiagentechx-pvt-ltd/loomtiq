import { listAuditEvents, type AuditEvent } from '@loomtiq/audit';
import { isUuid, permissionKey, type PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import { findEmployeeSummariesByCodes } from '@loomtiq/workforce';
import {
  securityEventQuerySchema,
  type SecurityActivity,
  type SecurityEventChange,
  type SecurityEventData,
  type SecurityEventPageData,
} from '@loomtiq/contracts';
import { securityEventsView } from '../domain/permissions';
import {
  securityEventFieldLabel,
  securityEventMessage,
  securityEventValueText,
} from '../domain/security-event-text';
import { rulesFor, securityEventRules, type SecurityEventRule } from '../domain/security-events';
import {
  findRoleCodes,
  findUserByEmployeeCode,
  findUserIdentities,
  findUserNamesByCodes,
} from '../infra/repository';
import { guard, invalid, read, type AdminDeps, type AdminPrincipal } from './admin';

/**
 * The security audit log: the stored audit rows that make up one of the
 * ten activities, one row per event, newest first. It reads only. The filter, the total and the
 * page are counted in the database over events, not over stored rows. It needs the tenant-wide
 * view, like the other administration reads.
 */
export async function listSecurityEvents(
  deps: AdminDeps,
  principal: AdminPrincipal,
  query: unknown,
): Promise<{ data: SecurityEventPageData }> {
  guard(deps, principal, permissionKey(securityEventsView));
  const parsed = securityEventQuerySchema.safeParse(query);
  if (!parsed.success) {
    throw invalid(parsed.error.issues);
  }
  const filter = parsed.data;
  return read(deps, principal, async (tx) => {
    const subjects = await subjectsFor(tx, filter.employeeCode);
    const page = await listAuditEvents(tx, {
      rules: rulesFor(filter.activity),
      from: new Date(filter.from),
      to: new Date(filter.to),
      ...(subjects ? { subjects } : {}),
      limit: filter.pageSize,
      offset: (filter.page - 1) * filter.pageSize,
    });
    const rows = await toRows(tx, page.events, deps.catalogue);
    return { data: { rows, total: page.total } };
  });
}

/** The employee code and the id of its user, so an event about either is found. Null: no filter. */
async function subjectsFor(tx: AppDatabase, code: string | undefined): Promise<string[] | null> {
  if (code === undefined) {
    return null;
  }
  const user = await findUserByEmployeeCode(tx, code);
  return [code.toLowerCase(), ...(user ? [user.id] : [])];
}

function ruleOf(event: AuditEvent): SecurityEventRule {
  const rule = securityEventRules.find((candidate) => candidate.key === event.ruleKey);
  if (!rule) {
    throw new Error(`The audit event rule ${event.ruleKey} is not registered.`);
  }
  return rule;
}

function fieldValue(event: AuditEvent, field: string): unknown {
  const entry = event.entries.find((item) => item.field === field);
  return entry ? (entry.after ?? entry.before) : null;
}

/** A user id, an employee code, or nothing: who the event is about. */
type Subject = { readonly userId: string } | { readonly code: string } | null;

function subjectOf(event: AuditEvent, rule: SecurityEventRule): Subject {
  if (rule.subject === 'entity') {
    return { userId: event.entityId };
  }
  if (rule.subject === 'actor') {
    return { userId: event.actorId };
  }
  if (rule.subject === 'none') {
    return null;
  }
  const value = fieldValue(event, rule.subject.field);
  if (typeof value !== 'string') {
    return null;
  }
  return rule.subject.field === 'employee_code' ? { code: value } : { userId: value };
}

async function toRows(
  tx: AppDatabase,
  events: readonly AuditEvent[],
  catalogue: PermissionCatalogue,
): Promise<SecurityEventData[]> {
  const rules = events.map(ruleOf);
  const subjects = events.map((event, index) =>
    subjectOf(event, rules[index] as SecurityEventRule),
  );
  const userIds = subjects.flatMap((subject) =>
    subject && 'userId' in subject && isUuid(subject.userId) ? [subject.userId] : [],
  );
  const users = await findUserIdentities(tx, userIds);
  const codes = subjects.flatMap((subject) => {
    if (!subject) {
      return [];
    }
    if ('code' in subject) {
      return [subject.code];
    }
    const user = users.get(subject.userId);
    return user ? [user.employeeCode] : [];
  });
  const employees = await findEmployeeSummariesByCodes(tx, [...new Set(codes)]);
  const namesByCode = await findUserNamesByCodes(
    tx,
    subjects.flatMap((subject) => (subject && 'code' in subject ? [subject.code] : [])),
  );
  const roleIds = events.flatMap((event, index) =>
    rules[index]?.key === 'role-rights' ? [event.entityId] : [],
  );
  const roles = await findRoleCodes(tx, roleIds);

  const rights = new Map(catalogue.list().map((item) => [permissionKey(item), item.label]));

  return events.map((event, index) => {
    const rule = rules[index] as SecurityEventRule;
    const subject = subjects[index] ?? null;
    let code: string | null = null;
    let name: string | null = null;
    if (subject && 'code' in subject) {
      code = subject.code;
      name = namesByCode.get(code.trim().toLowerCase()) ?? null;
    } else if (subject) {
      const user = users.get(subject.userId);
      code = user?.employeeCode ?? null;
      name = user?.displayName ?? null;
    }
    const employee = code === null ? undefined : employees.get(code.toLowerCase());
    return {
      id: event.id,
      at: new Date(event.occurredAt).toISOString(),
      employeeCode: employee?.code ?? code,
      employeeName: employee?.fullName ?? name,
      activity: rule.activity satisfies SecurityActivity,
      detail: detailOf(event, rule, roles),
      changes: changesOf(event, rights, rule),
      client: clientOf(event),
    };
  });
}

/** The address and browser a writer stored with the event, or null when it stored none. */
function clientOf(event: AuditEvent): SecurityEventData['client'] {
  const text = (field: string): string | null => {
    const value = fieldValue(event, field);
    return typeof value === 'string' ? value : null;
  };
  const ip = text('client_ip');
  const userAgent = text('user_agent');
  return ip === null && userAgent === null ? null : { ip, userAgent };
}

function detailOf(
  event: AuditEvent,
  rule: SecurityEventRule,
  roles: ReadonlyMap<string, string>,
): string {
  const actor = event.actorLabel;
  switch (rule.key) {
    case 'branch-switch':
      return securityEventMessage('securityEvent.branchChange');
    case 'user-created':
      return securityEventMessage('securityEvent.userCreated', { actor });
    case 'user-active':
      return securityEventMessage(
        fieldValue(event, 'active') === true
          ? 'securityEvent.userReactivated'
          : 'securityEvent.userDeactivated',
        { actor },
      );
    case 'assignment':
      return securityEventMessage(
        event.entries[0]?.action === 'delete'
          ? 'securityEvent.assignmentRemoved'
          : 'securityEvent.assignmentAdded',
        { actor },
      );
    case 'role-rights': {
      const role = roles.get(event.entityId);
      return role
        ? securityEventMessage('securityEvent.roleRights', { role, actor })
        : securityEventMessage('securityEvent.roleRightsUnknown', { actor });
    }
    case 'password-issue':
      return securityEventMessage(
        fieldValue(event, 'reason') === 'first'
          ? 'securityEvent.passwordFirst'
          : 'securityEvent.passwordReset',
        { actor },
      );
    case 'pin-issue':
      return securityEventMessage('securityEvent.pinIssued', { actor });
    case 'password-change':
      return securityEventMessage('securityEvent.passwordChanged');
    case 'sign-in':
      return securityEventMessage('securityEvent.signIn');
    case 'failed-sign-in':
      return securityEventMessage('securityEvent.failedSignIn', {
        reason: (
          securityEventValueText('category', fieldValue(event, 'category')) ?? 'unknown'
        ).toLowerCase(),
      });
    case 'exit-restriction':
      return securityEventMessage('securityEvent.exitRestriction', {
        status: String(fieldValue(event, 'hr_status') ?? ''),
      });
    case 'logout':
      return securityEventMessage('securityEvent.logout');
    case 'session-ended':
      return securityEventMessage(
        fieldValue(event, 'reason') === 'replaced'
          ? 'securityEvent.sessionReplaced'
          : fieldValue(event, 'reason') === 'absolute'
            ? 'securityEvent.sessionAbsolute'
            : 'securityEvent.sessionIdle',
      );
    case 'session-locked':
      return securityEventMessage('securityEvent.sessionLocked');
    case 'session-unlocked':
      return securityEventMessage('securityEvent.sessionUnlocked');
    default:
      throw new Error(`The audit event rule ${rule.key} has no text.`);
  }
}

/** The events that say who they are about by the row itself, so their `user_id` is not repeated as a change. */
const selfDescribing: ReadonlySet<string> = new Set([
  'sign-in',
  'failed-sign-in',
  'password-change',
  'logout',
  'session-ended',
  'session-locked',
  'session-unlocked',
]);

const clientFields: ReadonlySet<string> = new Set(['client_ip', 'user_agent']);

/**
 * The changed fields as labelled text. A role's rights are listed one by one, each by its label:
 * Yes where the role holds it and No where it does not, for the rights that moved.
 */
function changesOf(
  event: AuditEvent,
  rights: ReadonlyMap<string, string>,
  rule: SecurityEventRule,
): SecurityEventChange[] {
  const changes: SecurityEventChange[] = [];
  for (const entry of event.entries) {
    if (
      clientFields.has(entry.field) ||
      (selfDescribing.has(rule.key) && entry.field === 'user_id')
    ) {
      // The client is the row's `client` and the user is its employee: neither is a change.
      continue;
    }
    if (entry.field === 'permission_keys') {
      changes.push(...rightChanges(entry.before, entry.after, rights));
      continue;
    }
    const before = entry.action === 'insert' ? null : entry.before;
    const after = entry.action === 'delete' ? null : entry.after;
    changes.push({
      label: securityEventFieldLabel(entry.field),
      before: securityEventValueText(entry.field, before),
      after: securityEventValueText(entry.field, after),
    });
  }
  return changes;
}

function rightChanges(
  before: unknown,
  after: unknown,
  rights: ReadonlyMap<string, string>,
): SecurityEventChange[] {
  const had = new Set(Array.isArray(before) ? before.map(String) : []);
  const has = new Set(Array.isArray(after) ? after.map(String) : []);
  const yes = securityEventMessage('securityEvent.yes');
  const no = securityEventMessage('securityEvent.no');
  return [...new Set([...had, ...has])]
    .filter((key) => had.has(key) !== has.has(key))
    .map((key) => ({
      label: rights.get(key) ?? key,
      before: had.has(key) ? yes : no,
      after: has.has(key) ? yes : no,
    }))
    .sort((left, right) => left.label.localeCompare(right.label));
}
