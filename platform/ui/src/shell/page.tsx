import { Breadcrumb, Button } from 'antd';
import type { MouseEvent, Ref } from 'react';
import type { MessageKey, MessageValues } from '../i18n/en';
import { useMessages } from '../provider/use-ui';

export interface PageHeaderProps {
  titleKey: MessageKey;
  titleVars?: MessageValues;
  detail?: string;
  scopeNote?: string;
  primaryKey?: MessageKey;
  primaryVars?: MessageValues;
  onPrimary?: () => void;
  /** Lets a page move focus to its title when its view changes. */
  headingRef?: Ref<HTMLHeadingElement>;
}

export function PageHeader({
  titleKey,
  titleVars,
  detail,
  scopeNote,
  primaryKey,
  primaryVars,
  onPrimary,
  headingRef,
}: PageHeaderProps) {
  const t = useMessages();
  return (
    <header>
      <h1 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>
        {t(titleKey, titleVars)}
        {detail ? ` ${detail}` : ''}
      </h1>
      {scopeNote ? <p>{scopeNote}</p> : null}
      {primaryKey ? (
        <Button type="primary" onClick={onPrimary}>
          {t(primaryKey, primaryVars)}
        </Button>
      ) : null}
    </header>
  );
}

export interface Crumb {
  labelKey?: MessageKey;
  label?: string;
  /** Where the crumb leads. Without it the crumb is plain text. */
  href?: string;
}

/** A plain click goes through the host's router; a modified click opens the link as the browser would. */
function plainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

export function Breadcrumbs({
  items,
  onNavigate,
}: {
  items: Crumb[];
  /** Follows a crumb's `href` without a page load, so the host's unsaved-changes guard applies. */
  onNavigate?: (href: string) => void;
}) {
  const t = useMessages();
  const last = items.length - 1;
  return (
    <Breadcrumb
      {...{ 'aria-label': t('shell.breadcrumb') }}
      items={items.map((item, index) => {
        const title = item.labelKey ? t(item.labelKey) : item.label;
        const key = `${item.labelKey ?? item.label ?? 'crumb'}-${index}`;
        if (index === last) {
          return { key, title: <span aria-current="page">{title}</span> };
        }
        if (!item.href) {
          return { key, title };
        }
        const href = item.href;
        return {
          key,
          title,
          href,
          onClick: (event: MouseEvent<HTMLAnchorElement | HTMLSpanElement>) => {
            if (onNavigate && plainClick(event)) {
              event.preventDefault();
              onNavigate(href);
            }
          },
        };
      })}
    />
  );
}
