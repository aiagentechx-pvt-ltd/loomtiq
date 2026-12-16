import type { CSSProperties } from 'react';
import type { MessageKey } from '../i18n/en';
import { useMessages } from '../provider/use-ui';

export type ChecklistState = 'done' | 'warning' | 'pending';

export interface ChecklistRow {
  key: string;
  label: string;
  state: ChecklistState;
  detail?: string;
}

const MARKER_SIZE = 28;

const stateWord: Record<ChecklistState, MessageKey> = {
  done: 'checklist.state.done',
  warning: 'checklist.state.warning',
  pending: 'checklist.state.pending',
};

/** Drawn like the field mockups, not an icon font, so a screen reader hears nothing from it. */
function DoneTick() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden>
      <path
        d="M3 8.5l3.2 3.2L13 4.8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const markerStyle: Record<ChecklistState, CSSProperties> = {
  done: { background: 'var(--lq-tone-teal-strong)', color: 'var(--lq-color-inverse-text)' },
  warning: { background: 'var(--lq-warning)', color: 'var(--lq-color-inverse-text)' },
  pending: { background: 'var(--lq-muted)', color: 'var(--lq-text)' },
};

function markerGlyph(state: ChecklistState) {
  if (state === 'done') {
    return <DoneTick />;
  }
  if (state === 'warning') {
    return '!';
  }
  return '·';
}

function ChecklistMarker({ state }: { state: ChecklistState }) {
  return (
    <span
      className="lq-checklist-marker"
      data-state={state}
      aria-hidden
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxSizing: 'border-box',
        width: MARKER_SIZE,
        height: MARKER_SIZE,
        flex: 'none',
        borderRadius: '50%',
        fontSize: 13,
        fontWeight: 'var(--lq-font-weight-heading)',
        ...markerStyle[state],
      }}
    >
      {markerGlyph(state)}
    </span>
  );
}

/**
 * An ordered checklist: each row carries a round state mark, the caller's label, a catalogue
 * state word and an optional detail line. Colour never carries the state alone.
 */
export function Checklist({ rows }: { rows: readonly ChecklistRow[] }) {
  const message = useMessages();
  return (
    <ol className="lq-checklist" role="list">
      {rows.map((row) => (
        <li key={row.key} className="lq-checklist-item">
          <ChecklistMarker state={row.state} />
          <span className="lq-checklist-body">
            <span className="lq-checklist-label">{row.label}</span>
            <span className="lq-checklist-state-word">{message(stateWord[row.state])}</span>
            {row.detail ? <span className="lq-checklist-detail">{row.detail}</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}
