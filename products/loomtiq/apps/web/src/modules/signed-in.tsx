import type { ReactNode } from 'react';
import { CommandOwnerProvider, UiKitProvider } from '@loomtiq/ui/shell';

/** A screen as the shell draws it for a signed-in person. */
export function SignedIn({
  personId = 'person-1',
  children,
}: {
  personId?: string;
  children: ReactNode;
}) {
  return (
    <UiKitProvider timeZone="UTC">
      <CommandOwnerProvider owner={{ tenantId: 'tenant-1', personId, branchId: 'branch-1' }}>
        {children}
      </CommandOwnerProvider>
    </UiKitProvider>
  );
}
