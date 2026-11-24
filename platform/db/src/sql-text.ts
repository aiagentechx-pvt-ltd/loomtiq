import { createHash } from 'node:crypto';
import { MigrationError } from './errors';

const STATEMENT_BREAKPOINT = '--> statement-breakpoint';

export function hashSql(contents: string): string {
  return createHash('sha256').update(contents).digest('hex');
}

export function splitSqlStatements(contents: string): string[] {
  return contents
    .split(STATEMENT_BREAKPOINT)
    .map((part) => part.trim())
    .filter((part) => stripLeadingComments(part).trim() !== '');
}

/** Reject SQL that would commit early or leave a transaction. */
export function assertTransactionalSql(sqlText: string, label: string): void {
  const visible = stripSqlComments(sqlText);
  if (/create\s+index\s+concurrently/i.test(visible)) {
    throw new MigrationError(
      `${label} contains CREATE INDEX CONCURRENTLY. That statement cannot run inside the migration transaction. Concurrent indexes are not supported.`,
    );
  }
  for (const statement of splitSqlStatements(sqlText)) {
    const code = stripLeadingComments(statement).trim();
    if (/^(begin|commit|rollback|end)\b/i.test(code)) {
      throw new MigrationError(
        `${label} contains transaction control. The runner starts and commits the transaction.`,
      );
    }
  }
}

function stripLeadingComments(sqlText: string): string {
  let rest = sqlText.trim();
  for (;;) {
    if (rest.startsWith('--')) {
      const newline = rest.indexOf('\n');
      rest = (newline === -1 ? '' : rest.slice(newline + 1)).trim();
      continue;
    }
    if (rest.startsWith('/*')) {
      const end = rest.indexOf('*/');
      if (end === -1) {
        return '';
      }
      rest = rest.slice(end + 2).trim();
      continue;
    }
    return rest;
  }
}

function stripSqlComments(sqlText: string): string {
  return sqlText.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
}
