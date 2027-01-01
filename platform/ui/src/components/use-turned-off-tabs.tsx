import { Tooltip, type TabsProps as AntTabsProps, type TabsRef } from 'antd';
import {
  cloneElement,
  useId,
  useLayoutEffect,
  type HTMLAttributes,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';

const ARROW_STEPS: Partial<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1 };

/**
 * rc-tabs counts the next tab from the focused one among the enabled tabs, which a turned-off tab
 * is not, so it goes the wrong way. The arrows are handled here before they reach it.
 */
function moveFromTurnedOffTab(event: KeyboardEvent<HTMLElement>) {
  const step = ARROW_STEPS[event.code];
  const strip = event.currentTarget.closest('[role="tablist"]');
  if (!step || !strip) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  const tabs = [...strip.querySelectorAll<HTMLElement>('[role="tab"]')];
  const from = tabs.findIndex((tab) => event.currentTarget.contains(tab));
  // Every tab after this one in the direction of the arrow, wrapping at the ends.
  const ahead = tabs.map(
    (_, index) => tabs[(from + step * (index + 1) + tabs.length) % tabs.length],
  );
  ahead.find((tab) => tab?.getAttribute('aria-disabled') !== 'true')?.focus();
}

/** Shows the reason on hover of the tab, and on focus, which bubbles up from the tab button. */
function tabBarWithReasons(
  reasons: ReadonlyMap<string, string>,
): NonNullable<AntTabsProps['renderTabBar']> {
  return (barProps, DefaultTabBar) => (
    <DefaultTabBar {...barProps}>
      {(node) => {
        const reason = reasons.get(String(node.key));
        // The tab's wrapper `div`, which antd types without its props.
        const wrapper = node as ReactElement<HTMLAttributes<HTMLElement>>;
        return reason ? (
          <Tooltip key={node.key} title={reason} trigger={['hover', 'focus']}>
            {cloneElement(wrapper, { onKeyDownCapture: moveFromTurnedOffTab })}
          </Tooltip>
        ) : (
          node
        );
      }}
    </DefaultTabBar>
  );
}

interface TurnedOffTabs {
  isTurnedOff: (key: string) => boolean;
  renderTabBar: AntTabsProps['renderTabBar'];
  descriptions: ReactNode;
}

/**
 * Gives each turned-off tab its reason. antd takes a disabled tab out of the Tab order and has no
 * prop for its description, so both are set on the `tab` element: it must take focus to show the
 * reason. Render `descriptions` beside the strip.
 */
export function useTurnedOffTabs(
  tabsRef: RefObject<TabsRef | null>,
  items: readonly { key: string; disabledReason?: string }[],
): TurnedOffTabs {
  const base = useId();
  const reasons = new Map(
    items.flatMap((item) => (item.disabledReason ? [[item.key, item.disabledReason]] : [])),
  );
  // `aria-describedby` is a list split on spaces, so a key must not bring one into the id.
  const descriptionId = (key: string) => `${base}-${encodeURIComponent(key)}`;

  // No dependency array: antd rewrites `tabindex` on every render, so this runs after each one.
  // antd restores `tabindex` itself when a tab is turned on again.
  useLayoutEffect(() => {
    const wrappers = tabsRef.current?.nativeElement?.querySelectorAll('[data-node-key]');
    wrappers?.forEach((wrapper) => {
      const key = wrapper.getAttribute('data-node-key') ?? '';
      const tab = wrapper.querySelector('[role="tab"]');
      if (reasons.has(key)) {
        tab?.setAttribute('tabindex', '0');
        tab?.setAttribute('aria-describedby', descriptionId(key));
      } else {
        tab?.removeAttribute('aria-describedby');
      }
    });
  });

  return {
    isTurnedOff: (key: string) => reasons.has(key),
    renderTabBar: reasons.size > 0 ? tabBarWithReasons(reasons) : undefined,
    // The tooltip is only drawn while open, so the description has its own element.
    descriptions: [...reasons].map(([key, reason]) => (
      <span key={key} id={descriptionId(key)} hidden>
        {reason}
      </span>
    )),
  };
}
