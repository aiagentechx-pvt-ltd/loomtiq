import { theme } from 'antd';
import type { CSSProperties } from 'react';
import type { MessageKey } from '../i18n/en';
import { useMessages } from '../provider/use-ui';
import { buttonFills } from '../theme/palette-fills';

type StepState = 'done' | 'current' | 'waiting';

interface StepEntry {
  key: string;
  label: string;
  state: StepState;
}

const MARKER_SIZE = 24;
const STEP_GAP = 8;
const ROW_GAP = 8;
const COLUMN_GAP = 24;
const PILL_ROW_GAP = 6;
const PILL_MIN_WIDTH = 110;
const PILL_PADDING_BLOCK = 8;
const PILL_PADDING_INLINE = 10;

const stateWord: Record<StepState, MessageKey> = {
  done: 'status.stepDone',
  current: 'status.stepCurrent',
  waiting: 'status.stepWaiting',
};

/** The tick is drawn, not an icon font, so a screen reader hears nothing from it. */
function Tick() {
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

function StepMarker({ state, position }: { state: StepState; position: number }) {
  const { token } = theme.useToken();
  const stateStyle: Record<StepState, CSSProperties> = {
    done: { background: token.colorPrimaryBg, color: token.colorPrimaryText },
    current: { background: token.colorPrimary, color: token.colorTextLightSolid },
    waiting: {
      border: `1px solid ${token.colorBorder}`,
      color: token.colorTextSecondary,
    },
  };
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxSizing: 'border-box',
        width: MARKER_SIZE,
        height: MARKER_SIZE,
        flex: 'none',
        borderRadius: '50%',
        fontSize: token.fontSizeSM,
        fontVariantNumeric: 'tabular-nums',
        ...stateStyle[state],
      }}
    >
      {state === 'done' ? <Tick /> : position}
    </span>
  );
}

function MarkerSteps({ steps }: { steps: readonly StepEntry[] }) {
  const message = useMessages();
  const { token } = theme.useToken();
  return (
    <ol
      // list-style: none drops list semantics in Safari; role restores an ordered list for screen readers.
      role="list"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: `${ROW_GAP}px ${COLUMN_GAP}px`,
        margin: 0,
        padding: 0,
        listStyle: 'none',
      }}
    >
      {steps.map(({ key, label, state }, index) => (
        <li key={key} style={{ display: 'flex', alignItems: 'flex-start', gap: STEP_GAP }}>
          <StepMarker state={state} position={index + 1} />
          <span style={{ display: 'flex', flexDirection: 'column', color: token.colorText }}>
            <span aria-current={state === 'current' ? 'step' : undefined}>{label}</span>
            <span style={{ fontSize: token.fontSizeSM, color: token.colorTextSecondary }}>
              {message(stateWord[state])}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function PillLabel({
  label,
  state,
  position,
}: {
  label: string;
  state: StepState;
  position: number;
}) {
  const message = useMessages();
  return (
    <>
      <span className="lq-sr-only">{message(stateWord[state])}</span>
      <span
        aria-current={state === 'current' ? 'step' : undefined}
        style={{ flex: 1, display: 'inline-flex', alignItems: 'baseline', gap: STEP_GAP }}
      >
        <span aria-hidden="true" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
          {`${position} \u00b7 `}
        </span>
        {label}
        {state === 'done' ? <Tick /> : null}
      </span>
    </>
  );
}

function PillSteps({ steps }: { steps: readonly StepEntry[] }) {
  const { token } = theme.useToken();
  const pillFill: Record<StepState, CSSProperties> = {
    done: {
      background: token.colorSuccessBg,
      color: token.colorSuccessText,
    },
    current: {
      // Dark colorPrimary is too light for white text; the button fill stays #146F7E in both schemes.
      background: buttonFills.primary,
      color: token.colorTextLightSolid,
    },
    waiting: {
      background: token.colorFillTertiary,
      color: token.colorTextSecondary,
    },
  };
  return (
    <ol
      // list-style: none drops list semantics in Safari; role restores an ordered list for screen readers.
      role="list"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: PILL_ROW_GAP,
        margin: 0,
        padding: 0,
        listStyle: 'none',
        width: '100%',
      }}
    >
      {steps.map(({ key, label, state }, index) => (
        <li
          key={key}
          style={{
            flex: `1 1 ${PILL_MIN_WIDTH}px`,
            minWidth: PILL_MIN_WIDTH,
            display: 'flex',
            alignItems: 'center',
            gap: STEP_GAP,
            padding: `${PILL_PADDING_BLOCK}px ${PILL_PADDING_INLINE}px`,
            borderRadius: token.borderRadius,
            fontSize: token.fontSizeSM,
            fontWeight: 'var(--lq-font-weight-heading)',
            boxSizing: 'border-box',
            ...pillFill[state],
          }}
        >
          <PillLabel label={label} state={state} position={index + 1} />
        </li>
      ))}
    </ol>
  );
}

/**
 * An ordered list of steps, each done, current or waiting. The state is always a word, never colour
 * alone, and the current label carries `aria-current="step"`. Steps do not respond to clicks.
 */
export function Steps({
  steps,
  look = 'markers',
}: {
  steps: readonly StepEntry[];
  look?: 'markers' | 'pills';
}) {
  if (look === 'pills') {
    return <PillSteps steps={steps} />;
  }
  return <MarkerSteps steps={steps} />;
}
