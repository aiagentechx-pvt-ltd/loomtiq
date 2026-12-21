import { Button, theme, Tooltip } from 'antd';
import { useId, type ReactNode, type Ref } from 'react';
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
  /** Put on the title, so the page can move focus to it when its view changes. */
  headingRef?: Ref<HTMLHeadingElement>;
  detail?: string;
  /** One line under the title. */
  subtitle?: string;
  /** A teal tile with a glyph before the title, before the title. */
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
  headingRef,
  detail,
  subtitle,
  icon,
  actions,
  aside,
  footer,
  footerStart,
  children,
}: PageFrameProps) {
  const { token } = theme.useToken();
  const slots = useShellSlots();
  const id = useId();
  const owner = useAsideClaim(aside?.titleKey, id);
  const heading = (
    <PageHeader
      titleKey={titleKey}
      titleVars={titleVars}
      detail={detail}
      scopeNote={subtitle}
      headingRef={headingRef}
    />
  );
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
          {icon || subtitle ? <div className="lq-page-heading-text">{heading}</div> : heading}
          {actions}
          {slots && aside ? <AsideToggle owner={owner} /> : null}
        </div>
      </PageChromePortal>
      <div className="lq-page-body" style={{ gap: token.margin }}>
        {children}
      </div>
      <PageFooter start={footerStart} end={footer} />
      {slots && aside && owner ? createPortal(aside.content, slots.asideBody) : null}
    </div>
  );
}

/** The footer slot: drawn only when the page gives a start or an end. */
function PageFooter({ start, end }: { start: ReactNode; end: ReactNode }) {
  const hasFooter = start !== undefined || end !== undefined;
  return (
    <PageChromePortal slot="footer">
      {hasFooter ? (
        <div className="lq-page-footer">
          <div className="lq-page-footer-start">{start}</div>
          <div className="lq-page-footer-end">{end}</div>
        </div>
      ) : null}
    </PageChromePortal>
  );
}

function PageTile({ icon }: { icon: keyof typeof PAGE_TILES }) {
  const Drawn = PAGE_TILES[icon];
  return <Drawn />;
}
