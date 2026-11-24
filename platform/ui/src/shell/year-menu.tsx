import { Button, Dropdown, Flex, theme, type ModalProps } from 'antd';
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { StatusChip } from '../components/controls';
import { useSwitchGuard } from '../components/switch-guard';
import { UndoToast } from '../components/undo-toast';
import { useMessages } from '../provider/use-ui';
import { IconCheckSmall, IconChevronDown, IconLock } from './glyphs';

export interface YearOption {
  id: string;
  label: string;
  /** A closed year opens view only. */
  closed?: boolean;
}

export interface YearSwitcherProps {
  /** Newest first. With none the chip is not drawn; with one it has no menu. */
  years: readonly YearOption[];
  currentId: string;
  onChange?: (yearId: string) => void;
  /**
   * The last change, for the toast. A new `key` opens it; Undo asks to go back to `fromId`.
   * `notice` replaces "Now in", as when the held year closed and the tab moved.
   */
  switched?: { key: number; year: string; fromId: string | null; notice?: string } | null;
}

/** Year changes held back while the page's form is dirty, and the dialog that asks first. */
export function useYearChange(
  year: YearSwitcherProps | undefined,
  page: { dirty?: boolean; onSaveDirty?: () => Promise<boolean> },
  modalRender?: ModalProps['modalRender'],
) {
  const trigger = useRef<HTMLButtonElement>(null);
  const returnFocus = () => trigger.current?.focus();
  const { request, guard } = useSwitchGuard({
    dirty: page.dirty,
    onSave: page.onSaveDirty,
    modalRender,
    returnFocus,
  });
  const label = (id: string) => year?.years.find((option) => option.id === id)?.label ?? id;
  const choose = (yearId: string) => {
    if (!year || yearId === year.currentId) {
      return;
    }
    request({ from: label(year.currentId), to: label(yearId), go: () => year.onChange?.(yearId) });
  };
  return { choose, guard, trigger, returnFocus };
}

/** "Change financial year": each year with its state, the current one checked. */
function YearMenuPanel({
  years,
  currentId,
  onChoose,
  onClose,
}: {
  years: readonly YearOption[];
  currentId: string;
  onChoose: (yearId: string) => void;
  onClose: () => void;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  const list = useRef<HTMLDivElement>(null);
  const items = () => [
    ...(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []),
  ];
  useEffect(() => {
    const all = items();
    (all.find((item) => item.getAttribute('aria-checked') === 'true') ?? all[0])?.focus();
  }, []);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const all = items();
      const at = all.findIndex((item) => item === document.activeElement);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      all[(at + step + all.length) % all.length]?.focus();
    }
  };
  return (
    <div
      ref={list}
      role="menu"
      aria-label={t('shell.year.menu')}
      onKeyDown={onKeyDown}
      style={{
        width: 288,
        boxSizing: 'border-box',
        padding: token.paddingXS,
        background: token.colorBgElevated,
        borderRadius: token.borderRadiusLG,
        boxShadow: token.boxShadowSecondary,
      }}
    >
      {years.map((option) => {
        const current = option.id === currentId;
        return (
          <Button
            key={option.id}
            type="text"
            block
            role="menuitemradio"
            aria-checked={current}
            onClick={() => onChoose(option.id)}
            style={{
              justifyContent: 'flex-start',
              gap: token.sizeXS,
              height: token.controlHeightLG,
              background: current ? token.colorPrimaryBg : undefined,
            }}
          >
            <span style={{ flex: 1, minWidth: 0, textAlign: 'start' }}>{option.label}</span>
            <StatusChip tone={option.closed ? 'neutral' : 'success'}>
              {t(option.closed ? 'shell.year.closed' : 'shell.year.open')}
            </StatusChip>
            <span style={{ display: 'flex', width: 16, color: token.colorPrimary }}>
              {current ? <IconCheckSmall /> : null}
            </span>
          </Button>
        );
      })}
    </div>
  );
}

/** The financial-year chip: a menu of the company's years, or plain text when there is one. */
export function YearMenu({
  years,
  currentId,
  choose,
  trigger,
}: YearSwitcherProps & {
  choose: (yearId: string) => void;
  trigger?: RefObject<HTMLButtonElement | null>;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  const [open, setOpen] = useState(false);
  const current = years.find((option) => option.id === currentId) ?? years[0];
  if (!current) {
    return null;
  }
  const closed = current.closed === true;
  const name = t(closed ? 'shell.year.buttonViewOnly' : 'shell.year.button', {
    year: current.label,
  });
  // A closed year is a warning: the word "View only" carries it, the colour groups it.
  const tone = closed
    ? { background: token.colorWarningBg, color: token.colorWarningText }
    : undefined;
  const text = (
    <Flex component="span" align="center" gap={token.sizeXXS}>
      {closed ? <IconLock /> : null}
      {closed ? t('shell.year.viewOnly', { year: current.label }) : current.label}
    </Flex>
  );
  if (years.length < 2) {
    return (
      <span
        aria-label={name}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          height: token.controlHeightSM,
          marginInlineEnd: token.sizeXXS,
          padding: `0 ${token.paddingXS}px`,
          fontSize: token.fontSizeSM,
          borderRadius: token.borderRadius,
          background: token.colorFillTertiary,
          ...tone,
        }}
      >
        {text}
      </span>
    );
  }
  const close = () => {
    setOpen(false);
    trigger?.current?.focus();
  };
  return (
    <Dropdown
      trigger={['click']}
      open={open}
      onOpenChange={setOpen}
      destroyOnHidden
      popupRender={() => (
        <YearMenuPanel
          years={years}
          currentId={current.id}
          onClose={close}
          onChoose={(yearId) => {
            close();
            choose(yearId);
          }}
        />
      )}
    >
      <Button
        ref={trigger}
        variant="filled"
        color="default"
        size="small"
        aria-label={name}
        aria-haspopup="menu"
        aria-expanded={open}
        iconPlacement="end"
        icon={<IconChevronDown />}
        style={{ marginInlineEnd: token.sizeXXS, ...tone }}
      >
        {text}
      </Button>
    </Dropdown>
  );
}

/** "Now in <year>", with Undo, or the notice that the held year closed. */
export function YearSwitchedToast({
  switched,
  onUndo,
}: {
  switched: YearSwitcherProps['switched'];
  onUndo: (yearId: string) => void;
}) {
  const t = useMessages();
  const [shownKey, setShownKey] = useState<number | null>(null);
  const key = switched?.key ?? null;
  useEffect(() => {
    if (key !== null) {
      setShownKey(key);
    }
  }, [key]);
  if (!switched || shownKey !== switched.key) {
    return null;
  }
  const fromId = switched.fromId;
  return (
    <UndoToast
      key={switched.key}
      text={switched.notice ?? t('shell.year.switched', { year: switched.year })}
      actionLabel={t('shell.scope.undo')}
      onAction={
        fromId
          ? () => {
              setShownKey(null);
              onUndo(fromId);
            }
          : undefined
      }
      onTimeout={() => setShownKey(null)}
    />
  );
}
