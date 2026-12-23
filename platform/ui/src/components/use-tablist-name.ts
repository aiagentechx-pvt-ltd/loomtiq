import type { TabsRef } from 'antd';
import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Names the tab strip of the antd `Tabs` that takes the returned ref. antd puts an `aria-label` on
 * its role-less root, so the name is set on the `tablist` element itself, where assistive
 * technology reads it.
 */
export function useTablistName(name: string): RefObject<TabsRef | null> {
  const tabsRef = useRef<TabsRef>(null);
  useLayoutEffect(() => {
    tabsRef.current?.nativeElement
      ?.querySelector('[role="tablist"]')
      ?.setAttribute('aria-label', name);
  }, [name]);
  return tabsRef;
}
