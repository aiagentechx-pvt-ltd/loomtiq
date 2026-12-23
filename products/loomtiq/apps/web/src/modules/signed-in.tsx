import type { ReactNode } from 'react';
import { CommandOwnerProvider, UiKitProvider } from '@loomtiq/ui/shell';

/** A screen as the shell draws it for a signed-in person. */
export function SignedIn({
  personId = 'person-1',
  colorScheme,
  children,
}: {
  personId?: string;
  colorScheme?: 'light' | 'dark';
  children: ReactNode;
}) {
  return (
    <UiKitProvider timeZone="UTC" colorScheme={colorScheme}>
      <CommandOwnerProvider owner={{ tenantId: 'tenant-1', personId, branchId: 'branch-1' }}>
        {children}
      </CommandOwnerProvider>
    </UiKitProvider>
  );
}
