import { Client } from 'pg';

/** Reads as the database owner, past row-level security, for what a test must look at directly. */
async function read<T extends Record<string, unknown>>(
  adminUrl: string,
  text: string,
  values: unknown[],
): Promise<T[]> {
  const client = new Client({ connectionString: adminUrl });
  await client.connect();
  try {
    return (await client.query(text, values)).rows as T[];
  } finally {
    await client.end();
  }
}

export async function storageKeyOf(adminUrl: string, attachmentId: string): Promise<string> {
  const rows = await read<{ storage_key: string }>(
    adminUrl,
    'select storage_key from files.attachment where id = $1',
    [attachmentId],
  );
  const row = rows[0];
  if (!row) {
    throw new Error('the upload row is missing');
  }
  return row.storage_key;
}

export async function recordOfAttachment(
  adminUrl: string,
  attachmentId: string,
): Promise<{
  record_module: string | null;
  record_entity: string | null;
  record_id: string | null;
}> {
  const rows = await read<{
    record_module: string | null;
    record_entity: string | null;
    record_id: string | null;
  }>(
    adminUrl,
    'select record_module, record_entity, record_id from files.attachment where id = $1',
    [attachmentId],
  );
  const row = rows[0];
  if (!row) {
    throw new Error('the attachment row is missing');
  }
  return row;
}

export async function countRows(
  adminUrl: string,
  table: 'ticket' | 'ticket_history',
): Promise<number> {
  const rows = await read<{ total: string }>(
    adminUrl,
    `select count(*)::text as total from support.${table}`,
    [],
  );
  return Number(rows[0]?.total ?? 0);
}

export async function auditedFields(adminUrl: string, entityId: string): Promise<string[]> {
  const rows = await read<{ field_name: string }>(
    adminUrl,
    `select field_name from audit.audit_entry where entity_id = $1 order by field_name`,
    [entityId],
  );
  return rows.map((row) => row.field_name);
}
