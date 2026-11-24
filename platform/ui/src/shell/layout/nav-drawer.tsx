import { Drawer } from 'antd';
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { UiKitProvider } from '../../provider/ui-provider';
import { useMessages } from '../../provider/use-ui';
import type { LayoutConfig } from './config';

export interface NavDrawerProps {
  open: boolean;
  side: LayoutConfig['navSide'];
  /** The button that opened the drawer. Focus returns to it when the drawer is dismissed. */
  opener: RefObject<HTMLButtonElement | null>;
  onClose(): void;
  children: ReactNode;
}

/** The navigation below `lg`, or on a wide screen when the rail is hidden: a drawer on the navigation side. */
export function NavDrawer({ open, side, opener, onClose, children }: NavDrawerProps) {
  const t = useMessages();
  const wasOpen = useRef(false);
  // After the close commits, so the drawer's focus lock has let go. Escape, the mask and a pick
  // from inside the drawer all arrive here as `open` turning false.
  useEffect(() => {
    if (!open && wasOpen.current) {
      opener.current?.focus();
    }
    wasOpen.current = open;
  }, [open, opener]);
  return (
    <Drawer
      open={open}
      placement={side === 'start' ? 'left' : 'right'}
      title={t('shell.nav.drawer')}
      onClose={onClose}
      focusable={{ focusTriggerAfterClose: false }}
      classNames={{ body: 'lq-frame-drawer' }}
    >
      {/* The drawer renders outside the page root, so it needs the kit's variables again. */}
      <UiKitProvider>{children}</UiKitProvider>
    </Drawer>
  );
}
