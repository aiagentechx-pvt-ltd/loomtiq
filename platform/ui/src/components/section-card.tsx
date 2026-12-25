import { useId, type ReactNode } from 'react';

type SectionVariant = 'card' | 'plain' | 'inset';

const rootClasses: Record<SectionVariant, string> = {
  card: 'lq-section-card',
  plain: 'lq-section-card lq-section-plain',
  inset: 'lq-section-inset',
};

export interface SectionCardProps {
  /** Already translated by the caller; it names the section. */
  title: string;
  /** Sits at the end of the header, such as a count or a caption. */
  headerEnd?: ReactNode;
  /**
   * `inset` is a flat panel inside another card, not a second card. `plain` is a card without a
   * line under its title, for dashboards.
   */
  variant?: SectionVariant;
  children?: ReactNode;
}

/** A section named by its heading, with an optional node at the end of the header. */
export function SectionCard({ title, headerEnd, variant = 'card', children }: SectionCardProps) {
  const titleId = useId();
  const Heading = variant === 'inset' ? 'h3' : 'h2';
  return (
    <section className={rootClasses[variant]} aria-labelledby={titleId}>
      <div className="lq-section-card-head">
        <Heading id={titleId} className="lq-section-card-heading">
          {title}
        </Heading>
        {headerEnd !== undefined && headerEnd !== null ? (
          <span className="lq-section-card-end">{headerEnd}</span>
        ) : null}
      </div>
      <div className="lq-section-card-body">{children}</div>
    </section>
  );
}
