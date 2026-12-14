import { sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';

/** What `access.session_party_id()` returns inside this transaction. */
export async function readSessionParty(tx: AppDatabase): Promise<string | null> {
  const result = await tx.execute<{ party: string | null }>(
    sql`select access.session_party_id() as party`,
  );
  return result.rows[0]?.party ?? null;
}

/** Empties `app.user_id`, as a connection that no user has signed in on. */
export async function clearSessionUser(tx: AppDatabase): Promise<void> {
  await tx.execute(sql`select set_config('app.user_id', '', true)`);
}

/** Whether the current role holds execute on the function. */
export async function canRunSessionParty(tx: AppDatabase): Promise<boolean> {
  const result = await tx.execute<{ allowed: boolean }>(
    sql`select has_function_privilege(current_user, 'access.session_party_id()', 'execute') as allowed`,
  );
  return result.rows[0]?.allowed ?? false;
}

/** Whether purchasing's migration role can find the function, so its policies can call it. */
export async function purchasingOwnerFindsSessionParty(tx: AppDatabase): Promise<boolean> {
  const result = await tx.execute<{ allowed: boolean }>(
    sql`select has_schema_privilege('purchasing_owner', 'access', 'usage')
      and has_function_privilege('purchasing_owner', 'access.session_party_id()', 'execute') as allowed`,
  );
  return result.rows[0]?.allowed ?? false;
}
