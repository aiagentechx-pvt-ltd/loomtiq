import type { ChartMarker } from '@loomtiq/tokens';
import type { ReactNode } from 'react';

interface MarkerSpot {
  marker: ChartMarker;
  x: number;
  y: number;
  /** Half the width of the shape. */
  radius: number;
}

const OPEN_STROKE_WIDTH = 2;
const OUTLINE_STROKE_WIDTH = 1;

function markerPath({ marker, x, y, radius }: MarkerSpot): string {
  const diameter = radius * 2;
  switch (marker) {
    case 'circle':
    case 'ring':
      return `M${x - radius},${y} a${radius},${radius} 0 1,0 ${diameter},0 a${radius},${radius} 0 1,0 ${-diameter},0Z`;
    case 'square':
      return `M${x - radius},${y - radius} h${diameter} v${diameter} h${-diameter}Z`;
    case 'triangle':
      return `M${x},${y - radius} L${x + radius},${y + radius} L${x - radius},${y + radius}Z`;
    case 'diamond':
      return `M${x},${y - radius} L${x + radius},${y} L${x},${y + radius} L${x - radius},${y}Z`;
    case 'cross':
      return `M${x - radius},${y - radius} L${x + radius},${y + radius} M${x + radius},${y - radius} L${x - radius},${y + radius}`;
  }
}

function markerFill(marker: ChartMarker): string {
  if (marker === 'ring') {
    return 'var(--lq-surface)';
  }
  return marker === 'cross' ? 'none' : 'currentColor';
}

/**
 * One series marker, drawn in the colour of the surrounding `color` style so a legend and a
 * chart share it. Filled shapes carry a surface-coloured outline; the cross and the ring are open.
 */
export function MarkerGlyph({ children, ...spot }: MarkerSpot & { children?: ReactNode }) {
  const isOpen = spot.marker === 'cross' || spot.marker === 'ring';
  return (
    <path
      d={markerPath(spot)}
      fill={markerFill(spot.marker)}
      stroke={isOpen ? 'currentColor' : 'var(--lq-surface)'}
      strokeWidth={isOpen ? OPEN_STROKE_WIDTH : OUTLINE_STROKE_WIDTH}
    >
      {children}
    </path>
  );
}
