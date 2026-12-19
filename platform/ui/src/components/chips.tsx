import { fontWeightHeading } from '@loomtiq/tokens';
import { Tag as AntTag } from 'antd';
import type { ReactNode } from 'react';
import { useMessages, useUiKit } from '../provider/use-ui';
import { loomtiqTheme, type ToneName } from '../theme/palette';

const CHIP_GAP = 6;
const SHAPE_SIZE = 10;
const SHAPE_EDGE = 0.5;
const DASHED_WIDTH = 15;
const DASHED_HEIGHT = 8.5;
const DASHED_STROKE = 2;
const DASH_PATTERN = '3 2';
const ARROW_SIZE = 12;

/** The second cue of a status, after its word and colour. Each shape names one meaning. */
export type StatusShape = 'circle' | 'triangle' | 'diamond' | 'octagon' | 'square' | 'dashed';

const PILL_RADIUS = 999;
const PILL_PADDING_INLINE = 8;

/** The mockup's status pill: round ends and heavy weight; the size stays antd's small font size. The border adds the 9th pixel of side padding. */
export const pillChip = {
  borderRadius: PILL_RADIUS,
  fontWeight: fontWeightHeading,
  paddingInline: PILL_PADDING_INLINE,
} as const;

const inlineChip = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: CHIP_GAP,
} as const;

/** The edge points, in a 10 by 10 box, of the shapes drawn as polygons. */
const SHAPE_POINTS = {
  triangle: '5,0.5 9.5,9.5 0.5,9.5',
  diamond: '5,0.5 9.5,5 5,9.5 0.5,5',
  octagon: '2.9,0.5 7.1,0.5 9.5,2.9 9.5,7.1 7.1,9.5 2.9,9.5 0.5,7.1 0.5,2.9',
} as const;

function shapeDrawing(shape: StatusShape) {
  switch (shape) {
    case 'circle':
      return <circle cx="5" cy="5" r={5 - SHAPE_EDGE} fill="currentColor" />;
    case 'square':
      return <rect x="1" y="1" width="8" height="8" rx="1" fill="currentColor" />;
    case 'dashed':
      return (
        <rect
          x={DASHED_STROKE / 2}
          y={DASHED_STROKE / 2}
          width={DASHED_WIDTH - DASHED_STROKE}
          height={DASHED_HEIGHT - DASHED_STROKE}
          rx={DASHED_HEIGHT / 2}
          fill="none"
          stroke="currentColor"
          strokeWidth={DASHED_STROKE}
          strokeDasharray={DASH_PATTERN}
        />
      );
    default:
      return <polygon points={SHAPE_POINTS[shape]} fill="currentColor" />;
  }
}

/** A status shape in the chip's text colour. Hidden from assistive tech: the word carries the meaning. */
export function StatusShapeMark({ shape }: { shape: StatusShape }) {
  const dashed = shape === 'dashed';
  const width = dashed ? DASHED_WIDTH : SHAPE_SIZE;
  const height = dashed ? DASHED_HEIGHT : SHAPE_SIZE;
  return (
    <svg
      aria-hidden="true"
      data-status-shape={shape}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{ flex: 'none', display: 'block' }}
    >
      {shapeDrawing(shape)}
    </svg>
  );
}

export interface ToneChipProps {
  /** A palette tone: the same tone for the same category on every screen. */
  tone: ToneName;
  /** The category's name, from the caller. */
  children: ReactNode;
}

/**
 * A category as a word in a palette tone: strong text on the soft fill with the tone's border.
 * It has no dot and no shape, so it never reads as a status.
 */
export function ToneChip({ tone, children }: ToneChipProps) {
  // From context, not `--lq-tone-*`: a chip in a drawer or popover is portalled outside the provider.
  const colours = loomtiqTheme[useUiKit().colorScheme].tones[tone];
  return (
    <AntTag
      variant="outlined"
      style={{
        ...pillChip,
        background: colours.soft,
        color: colours.strong,
        borderColor: colours.border,
      }}
    >
      {children}
    </AntTag>
  );
}

export interface DirectionChipProps {
  direction: 'in' | 'out';
}

const DIRECTION_LABEL = { in: 'chip.direction.in', out: 'chip.direction.out' } as const;

/** An arrow into or out of the system, drawn in the chip's text colour. */
function DirectionArrow({ direction }: DirectionChipProps) {
  return (
    <svg
      aria-hidden="true"
      width={ARROW_SIZE}
      height={ARROW_SIZE}
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flex: 'none', display: 'block' }}
    >
      {direction === 'in' ? (
        <path d="M10 2 2 10M2 4.5V10h5.5" />
      ) : (
        <path d="M2 10 10 2M4.5 2H10v5.5" />
      )}
    </svg>
  );
}

/**
 * Which way a record moves, In or Out, in neutral colours with an arrow. It is not a status, so
 * it takes no tone.
 */
export function DirectionChip({ direction }: DirectionChipProps) {
  const label = useMessages()(DIRECTION_LABEL[direction]);
  return (
    <AntTag variant="filled" style={inlineChip}>
      <DirectionArrow direction={direction} />
      {label}
    </AntTag>
  );
}
