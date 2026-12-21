import { useId, type ReactNode } from 'react';
import { Glyph, StatusChip } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { ALWAYS_ON, GROUP_LOOK } from './policy-look';

export interface PolicyCardProps {
  headingKey: MessageKey;
  /** The values of the group, as rows. */
  children: ReactNode;
  /** The group's note and its always-on rules are true only for the customer level. */
  customerLevel: boolean;
}

/** One group of values: an icon, a title, one line saying what it does, then its rows. */
export function PolicyCard({ headingKey, children, customerLevel }: PolicyCardProps) {
  const t = useMessages();
  const titleId = useId();
  const look = GROUP_LOOK[headingKey];
  const alwaysOn = customerLevel ? (ALWAYS_ON[headingKey] ?? []) : [];
  return (
    <fieldset className="lq-policy-card" aria-labelledby={titleId}>
      <div className="lq-policy-card-head">
        {look ? (
          <span className="lq-policy-card-icon">
            <Glyph name={look.glyph} />
          </span>
        ) : null}
        <div>
          <h2 id={titleId}>{t(headingKey)}</h2>
          {look && customerLevel ? <p>{t(look.noteKey)}</p> : null}
        </div>
      </div>
      {children}
      {alwaysOn.map((item) => (
        <div key={item.labelKey} className="lq-policy-row">
          <div className="lq-policy-always">
            <p className="lq-field-label">{t(item.labelKey)}</p>
            {item.noteKey ? <p className="lq-field-hint">{t(item.noteKey)}</p> : null}
          </div>
          <StatusChip tone="neutral">{t('access.policy.alwaysOn')}</StatusChip>
        </div>
      ))}
    </fieldset>
  );
}
