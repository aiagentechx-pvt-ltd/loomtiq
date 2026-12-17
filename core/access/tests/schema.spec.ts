import { getTableName } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { postgresSchema } from '../domain/name';
import {
  appUser,
  branchAccessRequest,
  browserSession,
  passwordIssue,
  pushDevice,
  role,
  rolePermission,
  scopeAssignment,
  userPreference,
} from '../infra/schema';

describe('access schema', () => {
  it('keeps users, roles, grants, and assignments in the access schema', () => {
    for (const table of [
      appUser,
      role,
      rolePermission,
      scopeAssignment,
      browserSession,
      passwordIssue,
      branchAccessRequest,
      userPreference,
      pushDevice,
    ]) {
      expect(getTableConfig(table).schema).toBe(postgresSchema);
    }
    expect(getTableName(appUser)).toBe('app_user');
    expect(getTableName(rolePermission)).toBe('role_permission');
    expect(getTableName(scopeAssignment)).toBe('scope_assignment');
    expect(getTableName(browserSession)).toBe('browser_session');
    expect(getTableName(passwordIssue)).toBe('password_issue');
    expect(getTableName(branchAccessRequest)).toBe('branch_access_request');
    expect(getTableName(userPreference)).toBe('user_preference');
    expect(getTableName(pushDevice)).toBe('push_device');
  });
});
