import { useContext, useMemo, type ReactNode } from 'react';
import { UiKitContext } from './ui-context';

/**
 * Shows the instants inside it in this branch's IANA zone. A nested `UiKitProvider` would draw a
 * second kit root and theme for the sake of one value, so this changes the zone alone.
 */
export function BranchTimeZoneProvider({
  timeZone,
  children,
}: {
  timeZone: string;
  children: ReactNode;
}) {
  const kit = useContext(UiKitContext);
  const inBranchZone = useMemo(() => ({ ...kit, timeZone }), [kit, timeZone]);
  return <UiKitContext.Provider value={inBranchZone}>{children}</UiKitContext.Provider>;
}
