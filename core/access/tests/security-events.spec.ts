import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { securityActivities } from '@loomtiq/contracts';
import { permissions, securityEventsView } from '../domain/permissions';
import {
  securityEventFieldLabel,
  securityEventMessage,
  securityEventMessages,
  securityEventValueText,
} from '../domain/security-event-text';
import {
  pendingWriters,
  rulesFor,
  securityEventRules,
  writtenActivities,
  type SecurityEventRule,
} from '../domain/security-events';

describe('security event vocabulary', () => {
  it('registers the key audit.security-events.view as a report view', () => {
    expect(permissionKey(securityEventsView)).toBe('audit.security-events.view');
    const catalogue = new PermissionCatalogue();
    expect(() => catalogue.register(permissions)).not.toThrow();
    expect(catalogue.list().map((item) => permissionKey(item))).toContain(
      'audit.security-events.view',
    );
  });

  it('names every one of the ten activities as written or pending, never both', () => {
    const pending = Object.keys(pendingWriters);
    for (const activity of securityActivities) {
      const written = writtenActivities.includes(activity);
      expect([activity, written || pending.includes(activity)]).toEqual([activity, true]);
      expect([activity, written && pending.includes(activity)]).toEqual([activity, false]);
    }
    expect([...writtenActivities].sort()).toEqual([
      'access-change',
      'activity',
      'branch-change',
      'exit-restriction',
      'failed-login',
      'login',
      'logout',
      'password-change',
      'session-termination',
    ]);
  });

  it('gives each rule a unique key and a message, and filters by activity', () => {
    const keys = securityEventRules.map((rule) => rule.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(rulesFor(undefined)).toBe(securityEventRules);
    expect(rulesFor('access-change').map((rule) => rule.key)).toEqual([
      'user-created',
      'user-active',
      'assignment',
      'role-rights',
    ]);
    expect(rulesFor('login').map((rule) => rule.key)).toEqual(['sign-in']);
    expect(rulesFor('failed-login').map((rule) => rule.key)).toEqual(['failed-sign-in']);
    expect(rulesFor('password-change').map((rule) => rule.key)).toEqual([
      'password-issue',
      'pin-issue',
      'password-change',
    ]);
    expect(rulesFor('logout').map((rule) => rule.key)).toEqual(['logout']);
    expect(rulesFor('session-termination').map((rule) => rule.key)).toEqual(['session-ended']);
    expect(rulesFor('activity').map((rule) => rule.key)).toEqual([
      'session-locked',
      'session-unlocked',
    ]);
    expect(rulesFor('year-change')).toEqual([]);
  });

  it('ACC-A03 TC6 a temporary PIN issue is the password-change activity, matched by exactly one rule', () => {
    const matching = securityEventRules.filter(
      (rule) =>
        rule.module === 'access' &&
        rule.entity === 'pin_issue' &&
        (rule.actions ?? ['insert']).includes('insert'),
    );
    expect(matching.map((rule) => [rule.key, rule.activity])).toEqual([
      ['pin-issue', 'password-change'],
    ]);
  });

  it('keeps rules from picking the same stored row', () => {
    // Two rules on one entity must differ by action or by field.
    const byEntity = new Map<string, SecurityEventRule[]>();
    for (const rule of securityEventRules) {
      const key = `${rule.module}.${rule.entity}`;
      byEntity.set(key, [...(byEntity.get(key) ?? []), rule]);
    }
    for (const rules of byEntity.values()) {
      for (const [index, first] of rules.entries()) {
        for (const second of rules.slice(index + 1)) {
          const actions = (rule: typeof first) => rule.actions ?? ['insert', 'update', 'delete'];
          const sharedAction = actions(first).some((action) => actions(second).includes(action));
          const sharedField =
            first.fields === undefined ||
            second.fields === undefined ||
            first.fields.some((field) => second.fields?.includes(field));
          expect([first.key, second.key, sharedAction && sharedField]).toEqual([
            first.key,
            second.key,
            false,
          ]);
        }
      }
    }
  });

  it('SUP-A04 TC1 a supplier invitation is the user-created event and its new fields have labels', () => {
    const rule = securityEventRules.find((item) => item.key === 'user-created');
    // The rule reads the app_user insert whatever its fields, so user_kind and party_id need no new rule.
    expect(rule).toMatchObject({ module: 'access', entity: 'app_user', actions: ['insert'] });
    expect(rule?.fields).toBeUndefined();
    expect(securityEventFieldLabel('user_kind')).toBe('Kind of user');
    expect(securityEventFieldLabel('party_id')).toBe('Supplier');
  });

  it('fills a message template, leaving an unknown name as written', () => {
    expect(securityEventMessage('securityEvent.userCreated', { actor: 'E-1' })).toBe(
      'User created by E-1',
    );
    expect(securityEventMessage('securityEvent.userCreated')).toBe('User created by {actor}');
    expect(
      Object.keys(securityEventMessages).every((key) => key.startsWith('securityEvent.')),
    ).toBe(true);
  });

  it('labels fields and shows values as text, never as stored', () => {
    expect(securityEventFieldLabel('employee_code')).toBe('Employee code');
    expect(securityEventFieldLabel('something_new')).toBe('something_new');
    expect(securityEventValueText('active', true)).toBe('Yes');
    expect(securityEventValueText('active', false)).toBe('No');
    expect(securityEventValueText('reason', 'first')).toBe('First password');
    expect(securityEventValueText('reason', 'other')).toBe('other');
    expect(securityEventValueText('category', 'unknown-code')).toBe('Unknown employee code');
    expect(securityEventValueText('email', null)).toBeNull();
    expect(securityEventValueText('x', 3)).toBe('3');
    expect(securityEventValueText('x', ['a'])).toBe('["a"]');
  });
});
