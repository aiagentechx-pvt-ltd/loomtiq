import type { ActorType, AuditAction } from './constants';
import type { AuditValue } from './values';

/**
 * Whose event it is, for a filter by person. `entity` is the row's own entity id, `actor` is who
 * wrote it, `field` is the value of one stored field (the subject kept as data), and `none` is an
 * event about no single person, which a filter by person never keeps.
 */
export type EventSubject = 'entity' | 'actor' | 'none' | { readonly field: string };

/**
 * Picks the stored rows that make up one kind of event. A row matches when its module and entity
 * are these, its action is one of `actions` (when given) and its field is one of `fields` (when given) and not one of `excludeFields`.
 * Rules a caller passes together must not match the same row.
 */
export interface EventRule {
  /** Returned with each event so the caller knows which rule matched. */
  readonly key: string;
  readonly module: string;
  readonly entity: string;
  readonly actions?: readonly AuditAction[];
  readonly fields?: readonly string[];
  /** Fields never part of the event, such as the write pipeline's own `write_outcome` note. */
  readonly excludeFields?: readonly string[];
  readonly subject: EventSubject;
}

export interface EventQuery {
  readonly rules: readonly EventRule[];
  /** Both bounds are inclusive. */
  readonly from: Date;
  readonly to: Date;
  /**
   * Keeps an event whose subject, compared lower-cased, is one of these. A user id and an employee
   * code can both be listed. Empty means no event can match. Absent means no filter.
   */
  readonly subjects?: readonly string[];
  readonly limit: number;
  readonly offset: number;
}

export interface EventEntry {
  readonly id: string;
  readonly action: AuditAction;
  readonly field: string;
  readonly before: AuditValue | null;
  readonly after: AuditValue | null;
}

/** The rows of one record in one change set that one rule picked, folded into one event. */
export interface AuditEvent {
  /** The smallest entry id of the event: stable, and a uuid. */
  readonly id: string;
  readonly ruleKey: string;
  readonly occurredAt: string;
  readonly changeSetId: string;
  readonly module: string;
  readonly entity: string;
  readonly entityId: string;
  readonly actorType: ActorType;
  readonly actorId: string;
  readonly actorLabel: string;
  readonly branchId: string | null;
  readonly entries: readonly EventEntry[];
}

export interface EventPage {
  readonly total: number;
  readonly events: AuditEvent[];
}
