import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Flex, Typography, theme, type InputRef } from 'antd';
import { UndoToast } from '../components/undo-toast';
import type { MessageKey } from '../i18n/en';
import { useBranchClock, useMessages } from '../provider/use-ui';
import { IconCheckSmall, IconCustomise, IconPlusSmall, IconRotateCcw } from './glyphs';
import {
  addWidgets,
  defaultHome,
  dismissSuggestion,
  hideSuggestions,
  moveWidget,
  removeWidget,
  resizeWidget,
  viewOf,
  type HomeContext,
  type HomeLayout,
  type HomeWidget,
} from './home/model';
import { AddWidgetPanel } from './home/add-widget-panel';
import { SuggestionsRow } from './home/suggestions-row';
import { WidgetFrame } from './home/widget-frame';
import './shell.css';

export interface HomeFact {
  labelKey: MessageKey;
  value: string;
}

/** The line above the working context: who is signed in, and when they last were. */
export interface HomeGreeting {
  name: string;
  code: string;
  /** Left out when the tenant uses no division. */
  division?: string;
  /** An instant. `null` on a first sign-in. Absent when it is not known, so nothing is said. */
  lastSignInAt?: string | null;
}

export interface MyHomeProps {
  greeting?: HomeGreeting;
  widgets: readonly HomeWidget[];
  canUse: (screenKey: string) => boolean;
  /** The saved value. `undefined` while it is read; `null` when not set. */
  home: HomeLayout | null | undefined;
  /** False when the saved value could not be read: the default is drawn and nothing can be changed. */
  editable: boolean;
  /** Resolves once saved; rejects when the save failed (the host has already put the old value back). */
  onSave: (next: HomeLayout | null) => Promise<void>;
}

/** Good morning before noon, good afternoon before five, good evening after, by the browser clock. */
export function greetingKey(now: Date): MessageKey {
  const hour = now.getHours();
  if (hour < 12) {
    return 'shell.home.greeting.morning';
  }
  return hour < 17 ? 'shell.home.greeting.afternoon' : 'shell.home.greeting.evening';
}

/** `title` replaces the greeting itself, as "Customise" does; the line under it stays. */
function Greeting({ greeting, title }: { greeting: HomeGreeting; title?: string }) {
  const t = useMessages();
  const clock = useBranchClock();
  const { token } = theme.useToken();
  const parts = [
    greeting.division,
    greeting.code,
    greeting.lastSignInAt === null
      ? t('shell.home.firstSignIn')
      : greeting.lastSignInAt
        ? t('shell.home.lastSignIn', { at: clock.formatDateTime(greeting.lastSignInAt) })
        : undefined,
  ].filter((part) => part !== undefined && part !== '');
  return (
    <div>
      <Typography.Title level={2} style={{ margin: 0, fontSize: token.fontSizeHeading1 }}>
        {title ?? t(greetingKey(new Date()), { name: greeting.name })}
      </Typography.Title>
      <Typography.Text type="secondary" style={{ fontSize: token.fontSizeSM }}>
        {parts.map((part, index) => (
          <Fragment key={index}>
            {index > 0 ? <span aria-hidden="true"> · </span> : null}
            {part}
          </Fragment>
        ))}
      </Typography.Text>
    </div>
  );
}

interface Toast {
  key: number;
  text: string;
  /** The JSON of the value this toast saved: a different `home` closes it. */
  shownFor: string;
  /** The value before the change. Absent on a failure, which has no Undo. */
  undo?: { home: HomeLayout | null };
}

/** Elements to focus once `home` has changed, the first that is still on the page. */
type FocusCandidates = (() => HTMLElement | null | undefined)[];

/** The landing page: a 12-column grid of the widgets the user placed, with suggestions and Undo. */
export function MyHome({ greeting, widgets, canUse, home, editable, onSave }: MyHomeProps) {
  const t = useMessages();
  const { token } = theme.useToken();
  const ctx = useMemo<HomeContext>(() => ({ registry: widgets, canUse }), [widgets, canUse]);
  const loading = home === undefined;
  const canChange = editable && !loading;
  // A value that could not be read is never drawn or built on: the default stands in for it.
  const current = editable ? (home ?? null) : null;
  const view = viewOf(current, ctx);
  const empty = !loading && view.placed.length === 0;
  const [customisingState, setCustomising] = useState(false);
  const customising = customisingState && canChange;
  const [panelOpen, setPanelOpen] = useState(false);

  const [toast, setToast] = useState<Toast | null>(null);
  const toastCount = useRef(0);
  const pendingFocus = useRef<FocusCandidates | null>(null);
  const addButtons = useRef(new Map<string, HTMLElement>());
  const hideButton = useRef<HTMLButtonElement>(null);
  const customiseButton = useRef<HTMLButtonElement>(null);
  const addWidgetButton = useRef<HTMLButtonElement>(null);
  const headerAddButton = useRef<HTMLButtonElement>(null);
  const removeButtons = useRef(new Map<string, HTMLElement>());
  const [dragging, setDragging] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const panelOpener = useRef<HTMLElement | null>(null);
  const panelSearch = useRef<InputRef>(null);

  const homeJson = JSON.stringify(home ?? null);
  const seenJson = useRef(homeJson);
  useEffect(() => {
    if (seenJson.current === homeJson) {
      return;
    }
    seenJson.current = homeJson;
    // An Undo after a later change would drop that change.
    setToast((shown) => (shown && shown.shownFor !== homeJson ? null : shown));
    const candidates = pendingFocus.current;
    pendingFocus.current = null;
    candidates
      ?.map((candidate) => candidate())
      .find((element) => element)
      ?.focus();
  }, [homeJson]);

  const showToast = (text: string, shownFor: HomeLayout | null, undo?: HomeLayout | null) => {
    toastCount.current += 1;
    setToast({
      key: toastCount.current,
      text,
      shownFor: JSON.stringify(shownFor),
      undo: undo === undefined ? undefined : { home: undo },
    });
  };

  const save = (next: HomeLayout | null, text?: string, focus?: FocusCandidates) => {
    if (!canChange) {
      return;
    }
    const before = current;
    if (text !== undefined) {
      showToast(text, next, before);
    }
    pendingFocus.current = focus ?? null;
    onSave(next).catch(() => {
      pendingFocus.current = null;
      // The host has put `before` back, so the failure notice belongs to it.
      showToast(t('shell.home.saveFailed'), before);
    });
  };

  const addedText = (count: number) =>
    count === 1 ? t('shell.home.added.one') : t('shell.home.added.many', { count });

  /** When the focused control goes and no neighbour takes its place. */
  const focusPageAction: FocusCandidates = [
    () => customiseButton.current,
    () => headerAddButton.current,
    () => addWidgetButton.current,
  ];

  const focusFirst = (candidates: FocusCandidates) => {
    candidates
      .map((candidate) => candidate())
      .find((element) => element?.isConnected)
      ?.focus();
  };

  // Entering Customise puts focus on Add widget; leaving it, on Customise.
  const modeChanged = useRef(false);
  useEffect(() => {
    if (!modeChanged.current) {
      return;
    }
    modeChanged.current = false;
    focusFirst(customising ? [() => headerAddButton.current] : focusPageAction);
  });

  // After the close commits, so the drawer's focus lock has let go.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (!panelOpen && wasOpen.current) {
      focusFirst([() => panelOpener.current, ...focusPageAction]);
    }
    wasOpen.current = panelOpen;
  });

  /** After a chip goes: the next chip, else the previous one, else Hide, else Customise. */
  const focusAround = (index: number): FocusCandidates => {
    const ids = view.suggestions.map((widget) => widget.id);
    return [
      () => addButtons.current.get(ids[index + 1] ?? ''),
      () => addButtons.current.get(ids[index - 1] ?? ''),
      () => hideButton.current,
      ...focusPageAction,
    ];
  };

  const setMode = (next: boolean) => {
    modeChanged.current = true;
    setCustomising(next);
  };

  const openPanel = (event: { currentTarget: HTMLElement }) => {
    panelOpener.current = event.currentTarget;
    setPanelOpen(true);
  };

  /** Every add path: saves and toasts only what was appended, as the list stops at its limit. */
  const add = (ids: readonly string[], focus?: FocusCandidates) => {
    const next = addWidgets(current, ids, ctx);
    const added = next.widgets.length - (current ?? defaultHome(ctx)).widgets.length;
    if (added > 0) {
      save(next, addedText(added), focus);
    }
  };

  const useSuggested = () => {
    add(
      view.suggestions.map((widget) => widget.id),
      focusPageAction,
    );
  };

  /** After a tile goes: the next tile's remove, else the previous one's, else Add widget. */
  const remove = (index: number) => {
    const ids = view.placed.map(({ widget }) => widget.id);
    const id = ids[index];
    if (id === undefined) {
      return;
    }
    save(removeWidget(current, id, ctx), undefined, [
      () => removeButtons.current.get(ids[index + 1] ?? ''),
      () => removeButtons.current.get(ids[index - 1] ?? ''),
      () => headerAddButton.current,
    ]);
  };

  /** Moves the widget at `from` to sit where the widget at `to` is now. */
  const move = (from: number, to: number) => {
    const ids = view.placed.map(({ widget }) => widget.id);
    const id = ids[from];
    if (id === undefined || to < 0 || to >= ids.length || to === from) {
      return;
    }
    // Moving later lands after the target, moving earlier before it, as on a phone.
    const beforeId = to > from ? (ids[to + 1] ?? null) : (ids[to] ?? null);
    // The Arrange menu puts focus back on its own trigger; a drag leaves focus where it was.
    save(moveWidget({ home: current, id, beforeId, ctx }));
  };

  const endDrag = () => {
    setDragging(null);
    setDragOver(null);
  };

  const showCustomise = editable && !empty;
  const customiseTitle = t('shell.home.customise');
  const header = customising ? (
    <Flex align="center" justify="space-between" gap={token.size} wrap>
      {greeting ? (
        <Greeting greeting={greeting} title={customiseTitle} />
      ) : (
        <Typography.Title level={2} style={{ margin: 0, fontSize: token.fontSizeHeading1 }}>
          {customiseTitle}
        </Typography.Title>
      )}
      <Flex gap={token.sizeSM} wrap style={{ marginInlineStart: 'auto' }}>
        <Button ref={headerAddButton} icon={<IconPlusSmall />} onClick={openPanel}>
          {t('shell.home.addWidget')}
        </Button>
        <Button
          danger
          icon={<IconRotateCcw />}
          onClick={() => {
            save(null, t('shell.home.resetDone'));
          }}
        >
          {t('shell.home.reset')}
        </Button>
        <Button
          type="primary"
          icon={<IconCheckSmall />}
          onClick={() => {
            setMode(false);
          }}
        >
          {t('shell.home.done')}
        </Button>
      </Flex>
    </Flex>
  ) : greeting || showCustomise ? (
    <Flex align="center" justify="space-between" gap={token.size} wrap>
      {greeting ? <Greeting greeting={greeting} /> : null}
      {showCustomise ? (
        <Button
          ref={customiseButton}
          icon={<IconCustomise />}
          disabled={loading}
          onClick={() => {
            setMode(true);
          }}
          style={{ marginInlineStart: 'auto' }}
        >
          {t('shell.home.customise')}
        </Button>
      ) : null}
    </Flex>
  ) : null;

  const toastNode = toast ? (
    <UndoToast
      key={toast.key}
      text={toast.text}
      actionLabel={toast.undo ? t('shell.home.undo') : undefined}
      onAction={
        toast.undo
          ? () => {
              const undo = toast.undo;
              setToast(null);
              if (undo) {
                // Undo goes with its toast: inside the panel, focus stays there.
                save(
                  undo.home,
                  undefined,
                  panelOpen ? [() => panelSearch.current?.input] : focusPageAction,
                );
              }
            }
          : undefined
      }
      onTimeout={() => {
        setToast(null);
      }}
      inline={panelOpen && canChange}
    />
  ) : null;

  return (
    <Flex
      vertical
      gap={token.size}
      onKeyDown={(event) => {
        // Escape from the portalled panel bubbles here through React: the panel handles that one.
        if (
          event.key === 'Escape' &&
          customising &&
          !panelOpen &&
          !event.defaultPrevented &&
          event.currentTarget.contains(event.target as Node)
        ) {
          // The shell's own Escape would move focus to main.
          event.stopPropagation();
          setMode(false);
        }
      }}
    >
      {header}
      <div
        className="lq-home-grid"
        aria-busy={loading}
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(12, minmax(0, 1fr))',
          gap: token.size,
        }}
      >
        {view.placed.map(({ widget, span }, index) => (
          <WidgetFrame
            key={widget.id}
            widget={widget}
            span={span}
            customising={customising}
            loading={loading}
            onRemove={() => {
              remove(index);
            }}
            removeRef={(element) => {
              if (element) {
                removeButtons.current.set(widget.id, element);
              }
              return () => {
                removeButtons.current.delete(widget.id);
              };
            }}
            arrange={
              customising
                ? {
                    canMoveEarlier: index > 0,
                    canMoveLater: index < view.placed.length - 1,
                    onMove: (direction) => {
                      move(index, direction === 'earlier' ? index - 1 : index + 1);
                    },
                    onSize: (next) => {
                      save(resizeWidget({ home: current, id: widget.id, span: next, ctx }));
                    },
                  }
                : undefined
            }
            drag={
              customising
                ? {
                    dragging: dragging === widget.id,
                    over: dragOver === widget.id,
                    onStart: () => {
                      setDragging(widget.id);
                    },
                    onEnter: () => {
                      // Only a card of this page lights a drop target, not a file or a link.
                      if (dragging !== null) {
                        setDragOver(widget.id);
                      }
                    },
                    onDrop: () => {
                      const from = view.placed.findIndex((entry) => entry.widget.id === dragging);
                      endDrag();
                      if (from >= 0) {
                        move(from, index);
                      }
                    },
                    onEnd: endDrag,
                  }
                : undefined
            }
          />
        ))}
        {customising ? (
          <Button
            type="dashed"
            className="lq-home-add-tile"
            icon={<IconPlusSmall />}
            onClick={openPanel}
            style={{
              gridColumn: '1 / -1',
              height: 'auto',
              gap: token.sizeXS,
              padding: token.paddingMD,
              color: token.colorLink,
              background: 'transparent',
            }}
          >
            {t('shell.home.addWidget')}
          </Button>
        ) : null}
        {empty && !customising ? (
          <div
            className="lq-home-empty"
            style={{
              gridColumn: '1 / -1',
              gap: token.margin,
              padding: token.paddingLG,
              border: `${token.lineWidth}px dashed ${token.colorBorder}`,
              borderRadius: token.borderRadiusLG,
            }}
          >
            <Typography.Title level={2} style={{ margin: 0, fontSize: token.fontSizeHeading4 }}>
              {t('shell.home.empty')}
            </Typography.Title>
            {editable ? (
              <Flex gap={token.sizeSM} wrap justify="center">
                <Button
                  ref={addWidgetButton}
                  type="primary"
                  icon={<IconPlusSmall />}
                  onClick={openPanel}
                >
                  {t('shell.home.addWidget')}
                </Button>
                {view.suggestions.length > 0 ? (
                  <Button disabled={!view.canAdd} onClick={useSuggested}>
                    {t('shell.home.useSuggested')}
                  </Button>
                ) : null}
              </Flex>
            ) : null}
          </div>
        ) : null}
        {canChange && !customising && view.suggestionsShown ? (
          <SuggestionsRow
            suggestions={view.suggestions}
            canAdd={view.canAdd}
            addButtons={addButtons}
            hideRef={hideButton}
            onAdd={(index) => {
              const id = view.suggestions[index]?.id;
              if (id !== undefined) {
                add([id], focusAround(index));
              }
            }}
            onDismiss={(index) => {
              const id = view.suggestions[index]?.id;
              if (id !== undefined) {
                save(dismissSuggestion(current, id, ctx), undefined, focusAround(index));
              }
            }}
            onHide={() => {
              save(
                hideSuggestions(current, ctx),
                t('shell.home.suggestionsHidden'),
                focusPageAction,
              );
            }}
          />
        ) : null}
      </div>
      {canChange ? (
        <AddWidgetPanel
          open={panelOpen}
          placed={view.placed.map(({ widget }) => widget)}
          addable={view.addable}
          canAdd={view.canAdd}
          onAdd={(id, focusAfter) => {
            add([id], focusAfter);
          }}
          onClose={() => {
            setPanelOpen(false);
          }}
          toast={panelOpen ? toastNode : undefined}
          searchRef={panelSearch}
        />
      ) : null}
      {panelOpen && canChange ? null : toastNode}
    </Flex>
  );
}
