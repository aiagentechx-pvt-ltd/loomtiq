import { useId, type ReactNode } from 'react';

export interface SectionCardProps {
  /** Already translated by the caller; it names the section. */
  title: string;
  /** Sits at the end of the header, such as a count or a caption. */
  headerEnd?: ReactNode;
  /** `inset` is a flat panel inside another card, not a second card. */
  variant?: 'card' | 'inset';
  children?: ReactNode;
}

/** A section named by its heading, with an optional node at the end of the header. */
export function SectionCard({ title, headerEnd, variant = 'card', children }: SectionCardProps) {
  const titleId = useId();
  const isInset = variant === 'inset';
  const rootClass = isInset ? 'lq-section-inset' : 'lq-section-card';
  const Heading = isInset ? 'h3' : 'h2';
  return (
    <section className={rootClass} aria-labelledby={titleId}>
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
