import { useState, type ReactNode } from 'react';
import { LayoutProvider, useLayout } from '@loomtiq/ui/shell';
import { useSession } from '../session/session';
import { partyFrame, type PartyFrame } from './party-frame';

/** Nothing is read from or written to the browser: the supplier's colours last for this render. */
const unsaved = { getItem: () => null, setItem: () => undefined };

function PartyColours({ frame, children }: { frame: PartyFrame; children: ReactNode }) {
  const { config } = useLayout();
  const [first] = useState(() => ({ ...config, ...frame.colours }));
  return (
    <LayoutProvider storage={unsaved} initialLayout={first}>
      {children}
    </LayoutProvider>
  );
}

/**
 * Draws a supplier user's shell in the party's chrome colours over that browser's own layout,
 * without saving them: a staff user on the same browser keeps the layout they chose.
 */
export function PartyLayout({ children }: { children: ReactNode }) {
  const { menu } = useSession();
  const frame = menu ? partyFrame(menu) : null;
  return frame ? <PartyColours frame={frame}>{children}</PartyColours> : children;
}
