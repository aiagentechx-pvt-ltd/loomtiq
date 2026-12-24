import { Button, Drawer, Flex, Input, theme, Tooltip, type InputRef } from 'antd';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { useMessages } from '../provider/use-ui';
import { shellMetrics } from '../theme/shell-metrics';
import type { NavGroup } from './nav-types';
import { IconPin, IconSearch, IconX, IconXSmall, moduleIcons } from './glyphs';
import { Monogram } from './layout/monogram';
import { moduleScreens } from './layout/nav-model';

/** At most this many modules on the rail (`pinnedModules`). */
export const railPinLimit = 12;

export interface ModulesLauncherProps {
  /** The modules the user pinned to the rail, in order. `null` means not set: every module. */
  pinned: readonly string[] | null;
  /** The new pins after a pin or an unpin. */
  onPinChange: (next: string[]) => void;
}

const categories = ['standard', 'operations'] as const;

const focusables = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>('input, [role="link"], button')].filter(
    (element) => !element.hasAttribute('disabled'),
  );

/**
 * "All modules": a sheet that drops from under the header, with "Find a module" and the modules the
 * user holds as tiles, grouped Standard and Operations, each with Pin to rail. Escape, the mask and the
 * header's grid button (where it shows) close it; Tab stays inside while it is open; focus then returns to `opener`.
 */
export function ModulesLauncherPanel({
  open,
  opener,
  modules,
  selectedKey,
  pinned,
  onOpen,
  onPin,
  onClose,
}: {
  open: boolean;
  /** The button that opened the sheet. Focus returns to it when the sheet closes. */
  opener: RefObject<HTMLElement | null>;
  /** The modules the user holds, in navigation order, without fixed ones such as My Home. */
  modules: readonly NavGroup[];
  selectedKey?: string;
  /** The modules on the rail now. */
  pinned: readonly string[];
  onOpen: (screenKey: string) => void;
  onPin: (moduleKey: string, pin: boolean) => void;
  onClose: () => void;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  const searchId = useId();
  const [query, setQuery] = useState('');
  const search = useRef<InputRef>(null);
  const panel = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  // On close, focus goes back to the opener only if it was in the sheet: a press or focus elsewhere
  // in the header (search, a menu) closes the sheet and leaves focus where the person put it.
  useEffect(() => {
    if (!open && wasOpen.current) {
      setQuery('');
      const at = document.activeElement;
      if (!at || at === document.body || panel.current?.contains(at)) {
        opener.current?.focus();
      }
    }
    wasOpen.current = open;
  }, [open, opener]);
  useEffect(() => {
    if (!open) {
      return;
    }
    // The drawer root, not `panel`: the search takes focus as it mounts, before `panel` is set.
    const outside = (target: EventTarget | null) =>
      target instanceof Element &&
      !target.closest('.lq-launcher') &&
      // The grid button's own click closes the sheet. Closed here first, that click would open it again.
      !target.closest('.lq-launcher-trigger');
    const onPointer = (event: PointerEvent) => {
      if (outside(event.target)) {
        onClose();
      }
    };
    const onFocus = (event: FocusEvent) => {
      if (outside(event.target) && event.target !== document.body) {
        onClose();
      }
    };
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('focusin', onFocus);
    return () => {
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('focusin', onFocus);
    };
  }, [open, onClose]);
  const needle = query.trim().toLocaleLowerCase();
  const shown = modules.filter(
    (module) => needle === '' || t(module.labelKey).toLocaleLowerCase().includes(needle),
  );
  const openModule = (module: NavGroup) => {
    const first = moduleScreens(module)[0]?.key;
    if (first) {
      onOpen(first);
    }
  };
  const full = pinned.length >= railPinLimit;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === 'Tab' && panel.current) {
      const all = focusables(panel.current);
      const first = all[0];
      const last = all.at(-1);
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      }
    }
  };

  const tile = (module: NavGroup, index: number) => {
    const label = t(module.labelKey);
    const Icon = module.iconKey ? moduleIcons[module.iconKey] : undefined;
    const current = moduleScreens(module).some((screen) => screen.key === selectedKey);
    const isPinned = pinned.includes(module.key);
    const tone = module.category === 'operations' ? 'blue' : 'cyan';
    const active = needle !== '' && index === 0;
    return (
      <div
        key={module.key}
        className="lq-module-tile"
        data-current={current}
        style={{
          position: 'relative',
          borderRadius: token.borderRadius,
          background: current || active ? token.colorPrimaryBg : undefined,
        }}
      >
        <a
          role="link"
          tabIndex={0}
          aria-current={current ? 'page' : undefined}
          onClick={() => openModule(module)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              openModule(module);
            }
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: token.marginSM,
            minHeight: 52,
            padding: `${token.paddingXS}px 36px ${token.paddingXS}px ${token.paddingXS}px`,
            fontSize: token.fontSize,
            lineHeight: token.lineHeight,
            cursor: 'pointer',
            color: current ? token.colorPrimary : token.colorText,
            fontWeight: current ? token.fontWeightStrong : 400,
            borderRadius: token.borderRadius,
          }}
        >
          <span
            aria-hidden="true"
            style={{
              flex: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 40,
              height: 40,
              borderRadius: 10,
              background: `var(--lq-tone-${tone}-soft)`,
              color: `var(--lq-tone-${tone}-strong)`,
            }}
          >
            {Icon ? <Icon /> : <Monogram text={label} />}
          </span>
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
        </a>
        {current ? (
          <span
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: 14,
              bottom: 14,
              insetInlineStart: 0,
              width: 3,
              borderRadius: '0 3px 3px 0',
              background: 'var(--lq-chrome-marker)',
            }}
          />
        ) : null}
        {isPinned || !full ? (
          <Tooltip title={t(isPinned ? 'shell.modules.pinnedTip' : 'shell.modules.pinTip')}>
            <Button
              size="small"
              type={isPinned ? 'text' : 'default'}
              className="lq-module-pin"
              data-pinned={isPinned}
              aria-label={t(isPinned ? 'shell.modules.unpin' : 'shell.modules.pin', {
                module: label,
              })}
              icon={<IconPin />}
              onClick={() => onPin(module.key, !isPinned)}
              style={{
                position: 'absolute',
                top: '50%',
                insetInlineEnd: token.paddingXS,
                transform: 'translateY(-50%)',
                color: isPinned ? token.colorText : token.colorTextSecondary,
              }}
            />
          </Tooltip>
        ) : null}
      </div>
    );
  };

  let index = 0;
  const groups = categories
    .map((category) => ({
      category,
      inGroup: shown.filter((module) => (module.category ?? 'standard') === category),
    }))
    .filter(({ inGroup }) => inGroup.length > 0);
  return (
    <Drawer
      open={open}
      placement="top"
      size="auto"
      closable={false}
      autoFocus={false}
      destroyOnHidden
      aria-label={t('shell.modules.title')}
      onClose={onClose}
      onKeyDown={onKeyDown}
      // The sheet keeps Tab inside itself (onKeyDown); the header above it stays usable.
      focusable={{ trap: false, focusTriggerAfterClose: false }}
      rootClassName="lq-launcher"
      // The sheet drops from under the header, so the header stays in view and in use.
      rootStyle={{ top: shellMetrics.headerHeight }}
      styles={{
        section: {
          background: token.colorBgElevated,
          borderBottom: `${token.lineWidth}px solid ${token.colorBorderSecondary}`,
          boxShadow: token.boxShadowSecondary,
        },
        body: { padding: 0 },
      }}
    >
      <div
        ref={panel}
        className="lq-launcher-sheet"
        style={{
          maxHeight: `calc(100dvh - ${shellMetrics.headerHeight + 48}px)`,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div className="lq-launcher-inner" style={{ paddingBlock: token.padding }}>
          <Flex align="center" gap={token.marginXS}>
            <label htmlFor={searchId} className="lq-frame-sr">
              {t('shell.modules.find')}
            </label>
            <Input
              id={searchId}
              ref={search}
              autoFocus
              type="search"
              variant="filled"
              size="large"
              value={query}
              placeholder={t('shell.modules.find')}
              prefix={
                <span style={{ display: 'flex', color: token.colorTextSecondary }}>
                  <IconSearch />
                </span>
              }
              suffix={
                <kbd
                  className="lq-search-trigger-key"
                  style={{
                    fontSize: shellMetrics.keyHintFontSize,
                    border: `${token.lineWidth}px solid ${token.colorBorder}`,
                  }}
                >
                  {t('shell.modules.escape')}
                </kbd>
              }
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                const first = shown[0];
                if (event.key === 'Enter' && needle !== '' && first) {
                  event.preventDefault();
                  openModule(first);
                }
              }}
              style={{ flex: 1 }}
            />
            <Tooltip title={t('action.close')}>
              <Button
                type="text"
                size="large"
                aria-label={t('action.close')}
                icon={<IconX />}
                onClick={onClose}
              />
            </Tooltip>
          </Flex>
        </div>
        <div
          className="lq-launcher-inner"
          style={{ overflowY: 'auto', paddingBottom: token.paddingLG }}
        >
          {groups.length === 0 ? (
            <Flex vertical align="center" gap={token.sizeXS} style={{ padding: '32px 0 28px' }}>
              <strong style={{ color: token.colorText }}>{t('shell.modules.noMatch')}</strong>
              <Button
                type="text"
                icon={<IconXSmall />}
                onClick={() => {
                  setQuery('');
                  search.current?.focus();
                }}
              >
                {t('shell.modules.clear')}
              </Button>
            </Flex>
          ) : (
            groups.map(({ category, inGroup }) => {
              const name = t(
                category === 'standard' ? 'shell.modules.standard' : 'shell.modules.operations',
              );
              return (
                <section key={category} aria-label={name} style={{ marginTop: token.marginXS }}>
                  <Flex
                    aria-hidden="true"
                    align="baseline"
                    gap={token.marginXS}
                    style={{
                      padding: `${token.paddingXS}px ${token.paddingXS}px ${token.paddingXXS}px`,
                      fontSize: token.fontSizeSM,
                      lineHeight: token.lineHeightSM,
                      fontWeight: token.fontWeightStrong,
                      color: token.colorTextSecondary,
                    }}
                  >
                    {name}
                    <span style={{ fontWeight: 400, color: token.colorTextTertiary }}>
                      {inGroup.length}
                    </span>
                  </Flex>
                  <div className="lq-launcher-grid">
                    {inGroup.map((module) => tile(module, index++))}
                  </div>
                </section>
              );
            })
          )}
        </div>
      </div>
    </Drawer>
  );
}
