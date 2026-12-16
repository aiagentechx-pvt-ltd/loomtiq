import { theme } from 'antd';
import { Fragment, type CSSProperties } from 'react';

export interface ProcessLaneStep {
  key: string;
  label: string;
  description: string;
  href?: string;
}

const STEP_GAP = 8;
const STEP_MIN_WIDTH = 130;
const STEP_FLEX_BASIS = 140;
const LANE_PADDING = 12;

const laneStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'stretch',
  gap: STEP_GAP,
  margin: 0,
  padding: LANE_PADDING,
  listStyle: 'none',
  borderRadius: 8,
  background: 'var(--lq-muted)',
  border: '1px solid var(--lq-border)',
};

function ProcessLaneArrow() {
  const { token } = theme.useToken();
  return (
    <span
      aria-hidden="true"
      style={{
        alignSelf: 'center',
        color: token.colorTextSecondary,
        fontWeight: 'var(--lq-font-weight-heading)',
        flex: 'none',
      }}
    >
      {'→'}
    </span>
  );
}

function ProcessLaneBox({ step }: { step: ProcessLaneStep }) {
  const { token } = theme.useToken();
  const shell: CSSProperties = {
    flex: `1 1 ${STEP_FLEX_BASIS}px`,
    minWidth: STEP_MIN_WIDTH,
    padding: 10,
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    borderRadius: token.borderRadius,
    background: token.colorBgContainer,
    border: `1px solid ${token.colorBorder}`,
    color: token.colorText,
    textDecoration: 'none',
    boxSizing: 'border-box',
  };
  const body = (
    <>
      <span style={{ fontSize: token.fontSize, fontWeight: 'var(--lq-font-weight-heading)' }}>
        {step.label}
      </span>
      <span style={{ fontSize: token.fontSizeSM, color: token.colorTextSecondary }}>
        {step.description}
      </span>
    </>
  );
  if (step.href !== undefined) {
    return (
      <a href={step.href} style={shell}>
        {body}
      </a>
    );
  }
  return <span style={shell}>{body}</span>;
}

/**
 * Linked step boxes with arrows and a short description each, read in order as a list. A step with
 * `href` is a link; arrows are decorative.
 */
export function ProcessLane({ steps }: { steps: readonly ProcessLaneStep[] }) {
  const contentsItem: CSSProperties = { display: 'contents' };

  return (
    <ol
      // list-style: none drops list semantics in Safari; role restores an ordered list for screen readers.
      role="list"
      style={laneStyle}
    >
      {steps.map((step, index) => (
        <Fragment key={step.key}>
          {index > 0 ? (
            <li style={contentsItem}>
              <ProcessLaneArrow />
            </li>
          ) : null}
          <li style={contentsItem}>
            <ProcessLaneBox step={step} />
          </li>
        </Fragment>
      ))}
    </ol>
  );
}
