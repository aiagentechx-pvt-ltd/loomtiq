import { useEffect, useMemo, useState } from 'react';
import { openOrderSuppliersSchema, purchasingReadPaths } from '@loomtiq/contracts';
import { Button, translate } from '@loomtiq/ui/shell';
import {
  SupplierInviteDialog,
  accessScreenActions,
  createHttpAdminApi,
  readResult,
  type SupplierChoice,
} from '@loomtiq/access/ui';
import { useSession } from '../../session/session';
import { PageActions } from '../../shell/layout';

/**
 * The suppliers the buyer screens already list: purchasing's read, passed to access through this
 * host. Null when the read is refused or its answer is not the expected shape.
 */
export async function loadSupplierChoices(
  send: (path: string, init: RequestInit) => Promise<Response>,
): Promise<SupplierChoice[] | null> {
  try {
    const result = await readResult<unknown>(
      await send(purchasingReadPaths.openOrderSuppliers, { credentials: 'same-origin' }),
    );
    const parsed = result.ok ? openOrderSuppliersSchema.safeParse(result.data) : null;
    return parsed?.success ? parsed.data.rows : null;
  } catch {
    return null;
  }
}

/** The reset asks for the right to edit users in a corporate assignment; an invitation needs neither. */
function mayResetPassword(menu: ReturnType<typeof useSession>['menu']): boolean {
  return menu?.assignment?.level === 'corporate' && accessScreenActions(menu.menus, 'users').update;
}

type SupplierState =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; rows: SupplierChoice[] };

/** Route chunk: a buyer invites a person at a supplier. */
export default function SupplierInvitePage() {
  const { menu } = useSession();
  const api = useMemo(() => createHttpAdminApi(), []);
  const [suppliers, setSuppliers] = useState<SupplierState>({ kind: 'loading' });
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let live = true;
    void loadSupplierChoices(fetch).then((rows) => {
      if (live) {
        setSuppliers(rows ? { kind: 'ready', rows } : { kind: 'failed' });
      }
    });
    return () => {
      live = false;
    };
  }, []);
  const rows = suppliers.kind === 'ready' ? suppliers.rows : [];

  return (
    <>
      <PageActions>
        <Button
          primary
          disabled={rows.length === 0}
          onClick={() => {
            setOpen(true);
          }}
        >
          {translate('access.supplierInvite.title')}
        </Button>
      </PageActions>
      {suppliers.kind === 'failed' ? (
        <p role="alert">{translate('access.supplierInvite.suppliersFailed')}</p>
      ) : null}
      {suppliers.kind === 'ready' && rows.length === 0 ? (
        <p role="status">{translate('access.supplierInvite.suppliersEmpty')}</p>
      ) : null}
      <SupplierInviteDialog
        open={open}
        api={api}
        suppliers={rows}
        canResetPassword={mayResetPassword(menu)}
        onClose={() => {
          setOpen(false);
        }}
      />
    </>
  );
}
