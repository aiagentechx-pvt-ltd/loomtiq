import { Badge, Flex, theme } from 'antd';
import type { ReactNode } from 'react';
import type { MessageKey } from '../i18n/en';
import type { NavGroup, NavLink } from './nav-types';
import { moduleScreens } from './layout/nav-model';

/** The navigation count badge shows at most this value; above it the label reads `9+`. */
const navCountBadgeLimit = 9;

function navCountTotal(links: readonly NavLink[]): number {
  return links.reduce((sum, link) => sum + (link.count ?? 0), 0);
}

export function moduleNavCount(module: NavGroup): number {
  return navCountTotal(moduleScreens(module));
}

/** The solid count on a rail module or fly-out screen, matching the notifications bell badge. */
export function NavCountBadge({ count }: { count: number }) {
  if (count <= 0) {
    return null;
  }
  return (
    <Badge
      aria-hidden="true"
      className="lq-nav-count-badge"
      count={count}
      overflowCount={navCountBadgeLimit}
    />
  );
}

function NavScreenLabel({
  name,
  count,
  emphasizeName,
}: {
  name: string;
  count?: number;
  emphasizeName?: boolean;
}) {
  const { token } = theme.useToken();
  return (
    <Flex align="center" justify="space-between" gap={8} style={{ width: '100%' }}>
      <span
        className="lq-frame-screen-label"
        style={emphasizeName ? { fontWeight: token.fontWeightStrong } : undefined}
      >
        {name}
      </span>
      {count && count > 0 ? <NavCountBadge count={count} /> : null}
    </Flex>
  );
}

type Translate = (key: MessageKey, values?: { name: string; count: number }) => string;

/** Screen-reader phrase for a screen with a count; plain name when there is no count. */
export function navScreenAccessibleName(link: NavLink, translate: Translate): string {
  const name = translate(link.labelKey);
  const count = link.count;
  if (!count || count <= 0) {
    return name;
  }
  return translate('shell.nav.screenWaiting', { name, count });
}

/** A fly-out or screen-list menu row label with an optional count badge. */
export function navScreenMenuLabel(
  link: NavLink,
  translate: (key: MessageKey) => string,
  options?: { emphasizeName?: boolean },
): ReactNode {
  const name = translate(link.labelKey);
  const waiting = navScreenAccessibleName(link, translate);
  const emphasizeName = options?.emphasizeName;
  if (!link.count || link.count <= 0) {
    return <NavScreenLabel name={name} count={link.count} emphasizeName={emphasizeName} />;
  }
  return (
    <>
      <span aria-hidden="true">
        <NavScreenLabel name={name} count={link.count} emphasizeName={emphasizeName} />
      </span>
      <span className="lq-frame-sr">{waiting}</span>
    </>
  );
}

export function navModuleWaitingText(label: string, count: number, translate: Translate): string {
  return translate('shell.nav.moduleWaiting', { name: label, count });
}
