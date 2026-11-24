import { Button, Drawer } from 'antd';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { UiKitProvider } from '../../provider/ui-provider';
import { useMessages } from '../../provider/use-ui';
import { IconClose } from '../icons';
import { asideWidthRange, type LayoutConfig } from './config';
import { Resizer } from './resizer';
import { useShellSlots } from './slots';

/** Moves the slots' one content element into this host while it is active. */
function ContentHost({ element, active }: { element: HTMLElement; active: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (active) {
      host.current?.appendChild(element);
    }
  }, [active, element]);
  return <div ref={host} className="lq-frame-panel-body" />;
}

function CloseButton({ onClose }: { onClose(): void }) {
  const t = useMessages();
  return (
    <Button
      type="text"
      aria-label={t('shell.aside.close')}
      icon={<IconClose />}
      onClick={onClose}
    />
  );
}

export interface SidePanelRegionProps {
  mode: LayoutConfig['aside']['mode'];
  navSide: LayoutConfig['navSide'];
  /** Hidden below `lg`, where the panel is a bottom sheet. */
  narrow: boolean;
  width: number;
  committedWidth: number;
  onResizeInput(width: number): void;
  onResizeAbort(): void;
  onResize(width: number): void;
}

/**
 * The side panel region, opposite the navigation. In push mode it takes width beside the work
 * area; in overlay mode it floats over it. Empty until a page claims the panel and it is open.
 */
export function SidePanelRegion({
  mode,
  navSide,
  narrow,
  width,
  committedWidth,
  onResizeInput,
  onResizeAbort,
  onResize,
}: SidePanelRegionProps) {
  const t = useMessages();
  const slots = useShellSlots();
  const shown = slots?.asideOpen && slots.asideTitleKey && !narrow ? slots : null;
  const title = shown?.asideTitleKey ? t(shown.asideTitleKey) : '';
  const panel = useRef<HTMLElement>(null);
  const overlay = mode === 'overlay';
  const focusOnOpen = slots?.focusOnOpen;
  // An overlay covers the work, so an explicit open moves focus into it. The request is used up
  // on any open, so a later mode change or page mount never moves focus.
  useEffect(() => {
    if (!shown || !focusOnOpen?.current) {
      return;
    }
    focusOnOpen.current = false;
    if (overlay) {
      panel.current?.focus();
    }
  }, [shown, overlay, focusOnOpen]);
  // Escape from anywhere in an overlay panel closes it, and focus goes back to the toggle. The
  // content is portalled, so React events from it do not bubble here: listen on the document,
  // after the content's own handlers, and leave an Escape they used (a closing select) alone.
  // The shell's window-level Escape would then move focus to main, so it stops here.
  const close = shown?.closeAside;
  useEffect(() => {
    if (!close || !overlay) {
      return undefined;
    }
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        event.target instanceof Node &&
        panel.current?.contains(event.target)
      ) {
        event.stopPropagation();
        close();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close, overlay]);
  // The handle faces the work area: the panel's start edge when the navigation is at the start.
  const edge = navSide === 'start' ? 'start' : 'end';
  const resizer = (
    <Resizer
      value={committedWidth}
      min={asideWidthRange.min}
      max={asideWidthRange.max}
      edge={edge}
      label={t('shell.aside.resize')}
      onInput={onResizeInput}
      onAbort={onResizeAbort}
      onChange={onResize}
    />
  );
  return (
    <div className="lq-frame-aside" data-slot="shell-aside" data-mode={mode}>
      {shown ? (
        <aside
          ref={panel}
          aria-label={title}
          className="lq-frame-panel"
          style={{ width }}
          tabIndex={overlay ? -1 : undefined}
        >
          {edge === 'start' ? resizer : null}
          <div className="lq-frame-panel-header">
            <h2 className="lq-frame-panel-title">{title}</h2>
            <CloseButton onClose={shown.closeAside} />
          </div>
          <ContentHost element={shown.asideBody} active />
          {edge === 'end' ? resizer : null}
        </aside>
      ) : null}
    </div>
  );
}

/** Below `lg`, the side panel as a bottom sheet. Escape closes it and focus returns to the toggle. */
export function SidePanelSheet({ narrow }: { narrow: boolean }) {
  const t = useMessages();
  const slots = useShellSlots();
  if (!slots) {
    return null;
  }
  const { asideOpen, asideTitleKey, asideBody, closeAside } = slots;
  return (
    <Drawer
      open={narrow && asideOpen}
      placement="bottom"
      size="70%"
      title={asideTitleKey ? t(asideTitleKey) : undefined}
      closable={false}
      extra={<CloseButton onClose={closeAside} />}
      onClose={closeAside}
      // The slots return focus to the toggle themselves, after the close commits.
      focusable={{ focusTriggerAfterClose: false }}
      classNames={{ body: 'lq-frame-sheet-body' }}
    >
      {/* The sheet renders outside the page root, so it needs the kit's variables again. */}
      <UiKitProvider>
        <ContentHost element={asideBody} active={narrow && asideOpen} />
      </UiKitProvider>
    </Drawer>
  );
}
