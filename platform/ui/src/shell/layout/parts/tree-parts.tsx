import { Button, ConfigProvider, theme } from 'antd';
import { useEffect, useId, useRef, useState } from 'react';
import { useMessages, useUiKit } from '../../../provider/use-ui';
import { chromeSet } from '../../../theme/palette';
import { shellMetrics } from '../../../theme/shell-metrics';
import { shellRegionThemes } from '../../../theme/themes';
import { IconMenu } from '../../icons';
import { NavTree } from './nav-tree';
import type { NavPartProps } from './types';

/** Every module and its screens as a tree, in the side column on the rail colour. */
export function SideTree({ nav, selectedKey, onPick, collapsed, colour }: NavPartProps) {
  const { colorScheme } = useUiKit();
  return (
    <ConfigProvider theme={shellRegionThemes(colorScheme).navTree}>
      <NavTree
        nav={nav}
        selectedKey={selectedKey}
        onPick={onPick}
        collapsed={collapsed}
        menuTheme={chromeSet(colour, colorScheme).onDark ? 'dark' : 'light'}
      />
    </ConfigProvider>
  );
}

/** A button before the page title that opens every module and screen as a tree, over the page. */
export function TitleMenu({ nav, selectedKey, onPick }: NavPartProps) {
  const t = useMessages();
  const { token } = theme.useToken();
  const { colorScheme } = useUiKit();
  const [open, setOpen] = useState(false);
  const region = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const close = (restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) {
      button.current?.focus();
    }
  };
  // A press anywhere outside the button and the panel closes it.
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!region.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);
  return (
    <nav
      ref={region}
      aria-label={t('shell.nav.all')}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.stopPropagation();
          close(true);
        }
      }}
      style={{
        flex: 'none',
        position: 'relative',
        padding: `${token.sizeMD}px 0 0 ${token.sizeLG}px`,
      }}
    >
      <Button
        ref={button}
        aria-expanded={open}
        aria-controls={panelId}
        icon={<IconMenu />}
        onClick={() => setOpen((value) => !value)}
      >
        {t('shell.nav.menu')}
      </Button>
      {open ? (
        <div
          id={panelId}
          ref={(node) => {
            // Focus moves into the tree as it opens, to the current screen when it is shown.
            const target =
              node?.querySelector<HTMLElement>('[aria-current="page"]') ??
              node?.querySelector<HTMLElement>('[role="menuitem"]');
            target?.focus();
          }}
          style={{
            position: 'absolute',
            top: '100%',
            insetInlineStart: token.sizeLG,
            zIndex: token.zIndexPopupBase,
            width: shellMetrics.flyWidth,
            maxHeight: '70vh',
            overflow: 'auto',
            marginTop: token.marginXXS,
            padding: token.paddingXS,
            background: token.colorBgElevated,
            borderRadius: token.borderRadiusLG,
            boxShadow: token.boxShadowSecondary,
          }}
        >
          <ConfigProvider theme={shellRegionThemes(colorScheme).screenList}>
            <NavTree
              nav={nav}
              selectedKey={selectedKey}
              onPick={(key) => {
                close(false);
                onPick(key);
              }}
            />
          </ConfigProvider>
        </div>
      ) : null}
    </nav>
  );
}
