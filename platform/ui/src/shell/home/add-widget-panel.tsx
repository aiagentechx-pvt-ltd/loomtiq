import { Button, Drawer, Grid, Input, Tooltip, Typography, theme, type InputRef } from 'antd';
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { UiKitProvider } from '../../provider/ui-provider';
import { useMessages } from '../../provider/use-ui';
import { IconCheck, IconPlusSmall, IconSearch, IconX } from '../glyphs';
import type { HomeWidget } from './model';

export interface AddWidgetPanelProps {
  open: boolean;
  placed: readonly HomeWidget[];
  addable: readonly HomeWidget[];
  canAdd: boolean;
  /** `focusAfter`: where focus goes once the add is saved, the first that can take it. */
  onAdd: (id: string, focusAfter: (() => HTMLElement | null | undefined)[]) => void;
  onClose: () => void;
  /** A toast raised while the panel is open: drawn in it, so it is seen and inside the trap. */
  toast?: ReactNode;
  /** The search field, for focus that must stay in the panel, as after its toast's Undo. */
  searchRef?: RefObject<InputRef | null>;
}

const listStyle = { listStyle: 'none', margin: 0, padding: 0 } as const;

/** The panel's width from `sm` (576 px) up; below it the panel takes the whole width. */
export const addWidgetPanelWidth = 340;

/** The add control and the check mark share one column of this width. */
const markSize = 28;

function WidgetList({ label, children }: { label: string; children: ReactNode }) {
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

/** "Add widget": what is on My Home, and what can be added, both filtered by the search. */
export function AddWidgetPanel({
  open,
  placed,
  addable,
  canAdd,
  onAdd,
  onClose,
  toast,
  searchRef,
}: AddWidgetPanelProps) {
  const t = useMessages();
  const { token } = theme.useToken();
  const screens = Grid.useBreakpoint();
  const searchId = useId();
  const [query, setQuery] = useState('');
  const ownSearch = useRef<InputRef>(null);
  const search = searchRef ?? ownSearch;
  const addButtons = useRef(new Map<string, HTMLElement>());

  useEffect(() => {
    if (!open) {
      setQuery('');
    }
  }, [open]);

  const needle = query.trim().toLowerCase();
  const matches = (widget: HomeWidget) => t(widget.labelKey).toLowerCase().includes(needle);
  const shownPlaced = placed.filter(matches);
  const shownAddable = addable.filter(matches);
  const rowStyle = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: token.sizeSM,
    minHeight: token.controlHeightLG + token.marginXXS,
    padding: `0 ${token.padding}px 0 ${token.paddingMD}px`,
  } as const;
  const markStyle = {
    flex: 'none',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: markSize,
    height: markSize,
  } as const;

  return (
    <Drawer
      open={open}
      placement="right"
      // Below `sm` a 340 px panel would leave a sliver of the page beside it.
      size={screens.sm ? addWidgetPanelWidth : '100%'}
      title={t('shell.home.addWidget')}
      closable={{
        'aria-label': t('shell.home.panel.close'),
        closeIcon: <IconX />,
        placement: 'end',
      }}
      onClose={onClose}
      // The drawer renders outside the page root, so its body and footer sit in the kit's
      // `.lq-root` again, which draws the kit's focus ring on their controls.
      footer={toast ? <UiKitProvider>{toast}</UiKitProvider> : undefined}
      classNames={{ body: 'lq-home-panel', footer: 'lq-home-panel' }}
      styles={{
        header: {
          padding: `${token.paddingSM}px ${token.paddingSM}px ${token.paddingSM}px ${token.paddingMD}px`,
          borderBottom: 'none',
        },
        close: { width: markSize, height: markSize, color: token.colorTextSecondary },
        body: { padding: `0 0 ${token.padding}px` },
        footer: { padding: `${token.paddingSM}px ${token.paddingMD}px` },
      }}
      // Focus goes to the search, not the drawer's own root: on the first open as the field
      // mounts, and on a later one once the drawer has opened again.
      autoFocus={false}
      afterOpenChange={(opened) => {
        if (opened) {
          search.current?.focus();
        }
      }}
      // The page returns focus itself, to the opener or, once that has gone, a page action.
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
              <label htmlFor={searchId}>{t('shell.home.panel.search')}</label>
            </Typography.Text>
            <Input
              id={searchId}
              ref={search}
              autoFocus
              variant="filled"
              prefix={
                <span style={{ display: 'inline-flex', color: token.colorTextSecondary }}>
                  <IconSearch />
                </span>
              }
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
            />
          </div>
          {shownPlaced.length > 0 ? (
            <WidgetList label={t('shell.home.panel.onHome')}>
              {shownPlaced.map((widget) => (
                <li key={widget.id} style={rowStyle}>
                  <span className="lq-home-panel-name">{t(widget.labelKey)}</span>
                  <span
                    role="img"
                    aria-label={t('shell.home.panel.onHome')}
                    style={{ ...markStyle, color: token.colorSuccessText }}
                  >
                    <IconCheck />
                  </span>
                </li>
              ))}
            </WidgetList>
          ) : null}
          {shownAddable.length > 0 ? (
            <WidgetList label={t('shell.home.panel.add')}>
              {shownAddable.map((widget, index) => {
                const name = t(widget.labelKey);
                return (
                  <li key={widget.id} style={rowStyle}>
                    <span className="lq-home-panel-name">{name}</span>
                    <Tooltip title={t('shell.home.suggestion.add', { name })}>
                      <Button
                        ref={(element) => {
                          if (element) {
                            addButtons.current.set(widget.id, element);
                          }
                          return () => {
                            addButtons.current.delete(widget.id);
                          };
                        }}
                        className="lq-icon-button"
                        icon={<IconPlusSmall />}
                        style={{ width: markSize, height: markSize, minWidth: markSize }}
                        aria-label={t('shell.home.suggestion.add', { name })}
                        disabled={!canAdd}
                        onClick={() => {
                          const nextId = shownAddable[index + 1]?.id ?? '';
                          onAdd(widget.id, [
                            () => {
                              const next = addButtons.current.get(nextId);
                              return next && !next.matches(':disabled') ? next : null;
                            },
                            () => search.current?.input,
                          ]);
                        }}
                      />
                    </Tooltip>
                  </li>
                );
              })}
            </WidgetList>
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
  );
}
