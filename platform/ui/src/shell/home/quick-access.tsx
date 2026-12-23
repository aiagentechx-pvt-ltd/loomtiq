import { Button, Drawer, Grid, Input, Tooltip, Typography, theme, type InputRef } from 'antd';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { MessageKey } from '../../i18n/en';
import { UiKitProvider } from '../../provider/ui-provider';
import { useMessages } from '../../provider/use-ui';
import { IconPlus, IconPlusSmall, IconSearch, IconX, IconXSmall, moduleIcons } from '../glyphs';
import { addWidgetPanelWidth } from './add-widget-panel';

export interface QuickAccessItem {
  /** The screen key (`module.screen`), as stored in the user's preferences. */
  key: string;
  labelKey: MessageKey;
  /** A key into `moduleIcons`; without one the tile shows the label's first letter. */
  iconKey?: string;
}

export interface QuickAccessProps {
  /** The shortcuts in the user's order, already limited to screens the user may open. */
  placed: readonly QuickAccessItem[];
  /** Every screen the user may open, in menu order. */
  available: readonly QuickAccessItem[];
  /** The most shortcuts the preference holds. */
  limit: number;
  onOpen: (key: string) => void;
  onChange: (keys: string[]) => void;
}

/** The avatar identity colours a well can take, `--lq-avatar-1` to `-5`: at most five hues a screen. */
const wellColours = 5;

/** Icon wells cycle through the vivid colours by module, so one module keeps one colour. */
function toneFor(iconKey: string | undefined, order: readonly string[]): number {
  const index = iconKey ? order.indexOf(iconKey) : -1;
  return ((index < 0 ? 0 : index) % wellColours) + 1;
}

const wellSize = 40;
const markSize = 28;
const listStyle = { listStyle: 'none', margin: 0, padding: 0 } as const;

function Well({ item, tone }: { item: QuickAccessItem; tone: number }) {
  const t = useMessages();
  const Icon = item.iconKey ? moduleIcons[item.iconKey] : undefined;
  return (
    <span
      className="lq-quick-well"
      style={{
        width: wellSize,
        height: wellSize,
        background: `var(--lq-avatar-${tone})`,
        color: 'var(--lq-avatar-text)',
      }}
    >
      {Icon ? <Icon /> : t(item.labelKey).slice(0, 1)}
    </span>
  );
}

function PanelList({ label, children }: { label: string; children: ReactNode }) {
  const { token } = theme.useToken();
  const id = useId();
  return (
    <div>
      <Typography.Text
        id={id}
        type="secondary"
        style={{
          display: 'block',
          fontWeight: 'var(--lq-font-weight-label)',
          padding: `${token.padding}px ${token.paddingMD}px ${token.paddingXXS}px`,
          fontSize: token.fontSizeSM,
        }}
      >
        {label}
      </Typography.Text>
      <ul aria-labelledby={id} style={listStyle}>
        {children}
      </ul>
    </div>
  );
}

/** Quick access: shortcut tiles and a dashed Add tile that opens a panel to add or remove them. */
export function QuickAccess({ placed, available, limit, onOpen, onChange }: QuickAccessProps) {
  const t = useMessages();
  const { token } = theme.useToken();
  const screens = Grid.useBreakpoint();
  const searchId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const search = useRef<InputRef>(null);
  const opener = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
    }
  }, [open]);

  const moduleOrder = [...new Set(available.map((item) => item.iconKey ?? ''))];
  const placedKeys = new Set(placed.map((item) => item.key));
  const needle = query.trim().toLowerCase();
  const matches = (item: QuickAccessItem) => t(item.labelKey).toLowerCase().includes(needle);
  const shownPlaced = placed.filter(matches);
  const shownAddable = available.filter((item) => !placedKeys.has(item.key) && matches(item));
  const full = placed.length >= limit;
  const keys = placed.map((item) => item.key);

  const rowStyle = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: token.sizeSM,
    minHeight: token.controlHeightLG + token.marginXXS,
    padding: `0 ${token.padding}px 0 ${token.paddingMD}px`,
  } as const;
  const markStyle = { width: markSize, height: markSize, minWidth: markSize } as const;

  return (
    <>
      <ul className="lq-quick-grid" aria-label={t('shell.home.quickAccess')}>
        {placed.map((item) => (
          <li key={item.key}>
            <button
              type="button"
              className="lq-quick-tile"
              style={{ color: token.colorText, fontSize: token.fontSizeSM }}
              onClick={() => onOpen(item.key)}
            >
              <Well item={item} tone={toneFor(item.iconKey, moduleOrder)} />
              <span className="lq-quick-label">{t(item.labelKey)}</span>
            </button>
          </li>
        ))}
        <li>
          <button
            ref={opener}
            type="button"
            className="lq-quick-tile"
            style={{ color: token.colorTextSecondary, fontSize: token.fontSizeSM }}
            aria-haspopup="dialog"
            onClick={() => setOpen(true)}
          >
            <span
              className="lq-quick-well"
              style={{
                width: wellSize,
                height: wellSize,
                border: `1.5px dashed ${token.colorBorder}`,
              }}
            >
              <IconPlus />
            </span>
            <span className="lq-quick-label">{t('shell.home.quickAccess.add')}</span>
          </button>
        </li>
      </ul>
      <Drawer
        open={open}
        placement="right"
        size={screens.sm ? addWidgetPanelWidth : '100%'}
        title={t('shell.home.quickAccess')}
        closable={{
          'aria-label': t('shell.home.panel.close'),
          closeIcon: <IconX />,
          placement: 'end',
        }}
        onClose={() => setOpen(false)}
        classNames={{ body: 'lq-home-panel' }}
        styles={{
          header: {
            padding: `${token.paddingSM}px ${token.paddingSM}px ${token.paddingSM}px ${token.paddingMD}px`,
            borderBottom: 'none',
          },
          close: { width: markSize, height: markSize, color: token.colorTextSecondary },
          body: { padding: `0 0 ${token.padding}px` },
        }}
        autoFocus={false}
        afterOpenChange={(opened) => {
          if (opened) {
            search.current?.focus();
          } else {
            opener.current?.focus();
          }
        }}
        focusable={{ trap: true, focusTriggerAfterClose: false }}
      >
        <UiKitProvider>
          <div>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: token.sizeXXS,
                padding: `0 ${token.paddingMD}px ${token.paddingXXS}px`,
              }}
            >
              <Typography.Text type="secondary" style={{ fontSize: token.fontSizeSM }}>
                <label htmlFor={searchId}>{t('shell.home.quickAccess.search')}</label>
              </Typography.Text>
              <Input
                id={searchId}
                ref={search}
                variant="filled"
                prefix={
                  <span style={{ display: 'inline-flex', color: token.colorTextSecondary }}>
                    <IconSearch />
                  </span>
                }
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            {shownPlaced.length > 0 ? (
              <PanelList label={t('shell.home.quickAccess.placed')}>
                {shownPlaced.map((item) => {
                  const name = t(item.labelKey);
                  return (
                    <li key={item.key} style={rowStyle}>
                      <span className="lq-home-panel-name">{name}</span>
                      <Tooltip title={t('shell.home.remove', { name })}>
                        <Button
                          type="text"
                          className="lq-icon-button"
                          icon={<IconXSmall />}
                          style={markStyle}
                          aria-label={t('shell.home.remove', { name })}
                          onClick={() => {
                            onChange(keys.filter((key) => key !== item.key));
                            search.current?.focus();
                          }}
                        />
                      </Tooltip>
                    </li>
                  );
                })}
              </PanelList>
            ) : null}
            {shownAddable.length > 0 ? (
              <PanelList label={t('shell.home.panel.add')}>
                {shownAddable.map((item) => {
                  const name = t(item.labelKey);
                  return (
                    <li key={item.key} style={rowStyle}>
                      <span className="lq-home-panel-name">{name}</span>
                      <Tooltip title={t('shell.home.suggestion.add', { name })}>
                        <Button
                          className="lq-icon-button"
                          icon={<IconPlusSmall />}
                          style={markStyle}
                          aria-label={t('shell.home.suggestion.add', { name })}
                          disabled={full}
                          onClick={() => {
                            onChange([...keys, item.key]);
                            search.current?.focus();
                          }}
                        />
                      </Tooltip>
                    </li>
                  );
                })}
              </PanelList>
            ) : null}
            {shownPlaced.length === 0 && shownAddable.length === 0 ? (
              <Typography.Text
                type="secondary"
                style={{ display: 'block', padding: `${token.padding}px ${token.paddingMD}px` }}
              >
                {t('shell.scope.noMatch')}
              </Typography.Text>
            ) : null}
          </div>
        </UiKitProvider>
      </Drawer>
    </>
  );
}
