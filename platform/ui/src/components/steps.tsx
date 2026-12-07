import { theme } from 'antd';
import type { CSSProperties } from 'react';
import type { MessageKey } from '../i18n/en';
import { useMessages } from '../provider/use-ui';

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

const stateWord: Record<StepState, MessageKey> = {
  done: 'status.stepDone',
  current: 'status.stepCurrent',
  waiting: 'status.stepWaiting',
};

/** The tick is drawn, not an icon font, so a screen reader hears nothing from it. */
function Tick() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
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

/**
 * An ordered list of steps, each done, current or waiting, in a row that wraps. The state is
 * always a word under the label, never colour alone, and the current label carries
 * `aria-current="step"`. Steps do not respond to clicks.
 */
export function Steps({ steps }: { steps: readonly StepEntry[] }) {
  const message = useMessages();
  const { token } = theme.useToken();
  return (
    <ol
      // Safari drops list semantics once the list style is none.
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
