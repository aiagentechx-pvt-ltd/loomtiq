import type { CSSProperties, ReactNode, RefObject } from 'react';
import { identityCheckMethods } from '@loomtiq/contracts';
import { StatusChip, type ChipTone } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';

export type CheckMethod = (typeof identityCheckMethods)[number];

const CHECK_METHOD_KEYS: Record<CheckMethod, MessageKey> = {
  'id-card-seen': 'access.identityCheck.method.id-card-seen',
  'video-call': 'access.identityCheck.method.video-call',
  'known-in-person': 'access.identityCheck.method.known-in-person',
};

const titleRow: CSSProperties = { display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 };
const buttonRow: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8 };
const checkBox: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  margin: 0,
  padding: 16,
  border: '1px solid var(--lq-border)',
  borderRadius: 8,
  minWidth: 0,
};
const optionRow: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 16 };
const option: CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 8 };
const radio: CSSProperties = { accentColor: 'var(--lq-primary)' };

/** A section as a card: the title with its state beside it, and a muted line saying what it is for. */
export function PanelCard({
  headingId,
  headingRef,
  title,
  state,
  description,
  children,
}: {
  headingId: string;
  headingRef: RefObject<HTMLHeadingElement | null>;
  title: string;
  state: { text: string; tone: ChipTone };
  description: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={headingId} className="lq-panel">
      <div className="lq-panel-head">
        <div style={titleRow}>
          <h3 id={headingId} ref={headingRef} tabIndex={-1} style={{ margin: 0 }}>
            {title}
          </h3>
          <StatusChip tone={state.tone} dot>
            {state.text}
          </StatusChip>
        </div>
      </div>
      <p className="lq-section-note">{description}</p>
      {children}
    </section>
  );
}

/** Buttons at their natural width, side by side from the left. */
export function ButtonRow({ children }: { children: ReactNode }) {
  return <div style={buttonRow}>{children}</div>;
}

/** How the desk checked who is asking. A PIN is issued only once one is chosen. */
export function IdentityCheckChoice({
  method,
  onChange,
}: {
  method: CheckMethod | null;
  onChange: (method: CheckMethod) => void;
}) {
  const t = useMessages();
  return (
    <fieldset style={checkBox}>
      <legend className="lq-section-note" style={{ padding: '0 4px', fontWeight: 600 }}>
        {t('access.identityCheck.heading')}
      </legend>
      <p className="lq-section-note">{t('access.pins.identityCheckIntro')}</p>
      <div role="radiogroup" aria-label={t('access.pins.identityCheck')}>
        <div className="lq-section-note" aria-hidden="true">
          {t('access.identityCheck.method')} *
        </div>
        <div style={optionRow}>
          {identityCheckMethods.map((value) => (
            <label key={value} style={option}>
              <input
                type="radio"
                name="pin-identity-check"
                style={radio}
                checked={method === value}
                onChange={() => onChange(value)}
              />
              {t(CHECK_METHOD_KEYS[value])}
            </label>
          ))}
        </div>
      </div>
    </fieldset>
  );
}
