import { theme } from 'antd';
import type { CSSProperties } from 'react';
import { useMessages } from '../provider/use-ui';

const DOT_WIDTH = 28;
const DOT_HEIGHT = 6;
const DOT_GAP = 6;
const LABEL_GAP = 6;

type StepDotState = 'done' | 'current' | 'upcoming';

/**
 * "Step n of m" with a row of progress dots. The phrase is the accessible name; the dots are
 * decorative.
 */
export function StepDots({ current, total }: { current: number; total: number }) {
  const message = useMessages();
  const { token } = theme.useToken();
  const label = message('status.stepOf', { current, total });
  const dotFill: Record<StepDotState, string> = {
    done: token.colorSuccess,
    current: token.colorPrimary,
    upcoming: token.colorFillSecondary,
  };

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: DOT_GAP,
      }}
    >
      {Array.from({ length: total }, (_, index) => {
        const position = index + 1;
        let state: StepDotState = 'upcoming';
        if (position < current) {
          state = 'done';
        } else if (position === current) {
          state = 'current';
        }
        const dotStyle: CSSProperties = {
          display: 'block',
          width: DOT_WIDTH,
          height: DOT_HEIGHT,
          borderRadius: DOT_HEIGHT / 2,
          background: dotFill[state],
          flex: 'none',
        };
        return <span key={position} aria-hidden="true" style={dotStyle} />;
      })}
      <span
        style={{
          marginInlineStart: LABEL_GAP,
          fontSize: token.fontSizeSM,
          color: token.colorTextSecondary,
        }}
      >
        {label}
      </span>
    </div>
  );
}
