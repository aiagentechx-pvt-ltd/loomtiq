import { Button, Tooltip } from 'antd';
import { useId, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { MessageKey, MessageValues } from '../i18n/en';
import { useMessages } from '../provider/use-ui';
import { IconBoxTile, IconMonitorTile, IconWarehouse } from './glyphs';
import { IconShieldTile } from './glyphs-kit';
import { IconPanel } from './icons';
import { PageChromePortal, useAsideClaim, useShellSlots } from './layout/slots';
import { Breadcrumbs, PageHeader, type Crumb } from './page';

/** The glyph of each page tile a screen may ask for. */
const PAGE_TILES = {
  warehouse: IconWarehouse,
  box: IconBoxTile,
  monitor: IconMonitorTile,
  shield: IconShieldTile,
} as const;

export interface PageFrameProps {
  crumbs: Crumb[];
  /** Follows a crumb link through the host's router. */
  onCrumb?: (href: string) => void;
  titleKey: MessageKey;
  titleVars?: MessageValues;
  detail?: string;
  /** One line under the title. */
  subtitle?: string;
  /** A teal tile with a glyph before the title, and the title at the size of a record page. */
  icon?: keyof typeof PAGE_TILES;
  actions?: ReactNode;
  /** Context for the page, shown in the shell's side panel. Not shown outside the shell. */
  aside?: { titleKey: MessageKey; content: ReactNode };
  /** The page's action bar, at its end. */
  footer?: ReactNode;
  /** The start of the action bar, such as a count or a status. */
  footerStart?: ReactNode;
  children?: ReactNode;
}

function AsideToggle({ owner }: { owner: boolean }) {
  const t = useMessages();
  const slots = useShellSlots();
  if (!slots) {
    return null;
  }
  const { asideOpen, setAsideOpen, toggle } = slots;
  // One name; `aria-pressed` says whether the panel is open.
  const label = t('shell.aside.toggle');
  return (
    <Tooltip title={label}>
      <Button
        // Focus returns here when the panel closes, so only the owning page's toggle holds it.
        ref={owner ? toggle : undefined}
        aria-label={label}
        aria-pressed={asideOpen}
        icon={<IconPanel />}
        onClick={() => setAsideOpen(!asideOpen)}
      />
    </Tooltip>
  );
}

export function PageFrame({
  crumbs,
  onCrumb,
  titleKey,
  titleVars,
  detail,
  subtitle,
  icon,
  actions,
  aside,
  footer,
  footerStart,
  children,
}: PageFrameProps) {
  const slots = useShellSlots();
  const id = useId();
  const owner = useAsideClaim(aside?.titleKey, id);
  const hasAside = Boolean(slots && aside);
  const hasFooter = footer !== undefined || footerStart !== undefined;
  // The children keep one position, so moving the chrome never remounts them.
  return (
    <div className="lq-page">
      <PageChromePortal slot="header">
        {crumbs.length > 0 ? (
          <div className="lq-breadcrumb">
            <Breadcrumbs items={crumbs} onNavigate={onCrumb} />
          </div>
        ) : null}
        <div className={icon ? 'lq-page-heading lq-page-heading-tile' : 'lq-page-heading'}>
          {icon ? (
            <span className="lq-page-tile" aria-hidden="true">
              <PageTile icon={icon} />
            </span>
          ) : null}
          {icon || subtitle ? (
            <div className="lq-page-heading-text">
              <PageHeader titleKey={titleKey} titleVars={titleVars} detail={detail} />
              {subtitle ? <p>{subtitle}</p> : null}
            </div>
          ) : (
            <PageHeader titleKey={titleKey} titleVars={titleVars} detail={detail} />
          )}
          {actions}
          {hasAside ? <AsideToggle owner={owner} /> : null}
        </div>
      </PageChromePortal>
      {children}
      <PageChromePortal slot="footer">
        {hasFooter ? (
          <div className="lq-page-footer">
            <div className="lq-page-footer-start">{footerStart}</div>
            <div className="lq-page-footer-end">{footer}</div>
          </div>
        ) : null}
      </PageChromePortal>
      {slots && aside && owner ? createPortal(aside.content, slots.asideBody) : null}
    </div>
  );
}

function PageTile({ icon }: { icon: keyof typeof PAGE_TILES }) {
  const Drawn = PAGE_TILES[icon];
  return <Drawn />;
}
