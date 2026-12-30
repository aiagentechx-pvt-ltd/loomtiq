import { chartSeriesMarks } from '@loomtiq/tokens';
import { AxisBottom, AxisLeft } from '@visx/axis';
import { Group } from '@visx/group';
import { scaleBand, scaleLinear, scalePoint } from '@visx/scale';
import { Bar, LinePath } from '@visx/shape';
import { ChartLegend } from './chart-legend';
import { MarkerGlyph } from './chart-marker';
import {
  drawingNumber,
  limitSeries,
  thinnedCategories,
  type TrendSeries,
} from './trend-chart-data';
import { useContainerWidth } from './use-container-width';
import { useMessages } from '../provider/use-ui';

const DEFAULT_WIDTH = 560;
const DEFAULT_HEIGHT = 220;
/** The top keeps the label of a target that is the highest figure of the chart. */
const MARGIN = { top: 20, right: 16, bottom: 28, left: 44 };
const Y_TICKS = 4;
const MIN_LABEL_WIDTH = 56;
const MARKER_RADIUS = 4;
const TARGET_DASH = '5 4';
const TARGET_LABEL_GAP = 6;
/** The target's label above its line, with its gap. */
const TARGET_LABEL_ROOM = 22;
const LAST_VALUE_BELOW = 18;
const LAST_VALUE_ABOVE = 10;
/** A target's line this close under a point still leaves the value below the point free of it. */
const TARGET_LINE_AT_POINT = 5;
const COLUMN_BAND_PADDING = 0.25;
const COLUMN_GROUP_PADDING = 0.1;

export interface TrendTarget {
  label: string;
  /** A decimal string on the same scale as the series. */
  value: string;
}

export interface TrendChartProps {
  /** Names the chart for screen readers: it becomes the caption of the text table. */
  name: string;
  kind: 'line' | 'columns';
  categories: readonly string[];
  /** Up to six; from the sixth on they are added together into Other. */
  series: readonly TrendSeries[];
  target?: TrendTarget;
  /** `labelled` writes each line's last value at its point. Columns ignore it. */
  lastValue?: 'labelled';
  /** Pixels. Measured from the container when absent. */
  width?: number;
  height?: number;
}

function ChartTable({
  name,
  categories,
  series,
  target,
}: Pick<TrendChartProps, 'name' | 'categories' | 'target'> & {
  series: readonly TrendSeries[];
}) {
  const t = useMessages();
  return (
    <table className="lq-sr-only">
      <caption>{name}</caption>
      <thead>
        <tr>
          <th scope="col">{t('form.trendChart.category')}</th>
          {series.map((member, index) => (
            <th key={`${member.label}-${index}`} scope="col">
              {member.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {categories.map((category, row) => (
          <tr key={`${category}-${row}`}>
            <th scope="row">{category}</th>
            {series.map((member, index) => (
              <td key={`${member.label}-${index}`}>
                {member.values[row] ?? t('form.trendChart.noValue')}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      {target ? (
        <tfoot>
          <tr>
            <th scope="row">{target.label}</th>
            <td colSpan={Math.max(1, series.length)}>{target.value}</td>
          </tr>
        </tfoot>
      ) : null}
    </table>
  );
}

interface Frame {
  series: readonly TrendSeries[];
  categories: readonly string[];
  /** Each series' values as numbers, for drawing only. Null leaves a gap. */
  drawn: readonly (readonly (number | null)[])[];
  innerWidth: number;
  innerHeight: number;
  yScale: ReturnType<typeof scaleLinear<number>>;
  xOf: (category: string) => number;
  groupScale: ReturnType<typeof scaleBand<number>>;
  targetNumber: number | undefined;
}

function buildFrame(props: {
  series: readonly TrendSeries[];
  categories: readonly string[];
  kind: TrendChartProps['kind'];
  target: TrendTarget | undefined;
  width: number;
  height: number;
}): Frame {
  const { series, categories, kind, target, width, height } = props;
  for (const member of series) {
    if (member.values.length !== categories.length) {
      throw new Error(
        `TrendChart series "${member.label}" has ${member.values.length} values for ${categories.length} categories`,
      );
    }
  }
  const innerWidth = Math.max(0, width - MARGIN.left - MARGIN.right);
  const innerHeight = Math.max(0, height - MARGIN.top - MARGIN.bottom);
  const drawn = series.map((member) =>
    member.values.map((value) => (value === null ? null : drawingNumber(value))),
  );
  const targetNumber = target ? drawingNumber(target.value) : undefined;
  const everyNumber = [...drawn.flat(), targetNumber ?? null].filter((value) => value !== null);
  const yScale = scaleLinear<number>({
    domain: [Math.min(0, ...everyNumber), Math.max(0, ...everyNumber)],
    range: [innerHeight, 0],
    nice: true,
  });
  const xScale = categoryScale(kind, categories, innerWidth);
  const groupScale = scaleBand<number>({
    domain: series.map((_, index) => index),
    range: [0, 'bandwidth' in xScale ? xScale.bandwidth() : 0],
    padding: COLUMN_GROUP_PADDING,
  });
  return {
    series,
    categories,
    drawn,
    innerWidth,
    innerHeight,
    yScale,
    xOf: (category) => xScale(category) ?? 0,
    groupScale,
    targetNumber,
  };
}

function categoryScale(
  kind: TrendChartProps['kind'],
  categories: readonly string[],
  width: number,
) {
  const domain = [...categories];
  if (kind === 'line') {
    return scalePoint<string>({ domain, range: [0, width], padding: 0.5 });
  }
  return scaleBand<string>({ domain, range: [0, width], padding: COLUMN_BAND_PADDING });
}

function Columns({ frame }: { frame: Frame }) {
  const { series, categories, drawn, yScale, xOf, groupScale } = frame;
  const zeroY = yScale(0);
  return series.map((member, seriesIndex) =>
    categories.map((category, row) => {
      const value = drawn[seriesIndex]?.[row] ?? null;
      return value === null ? null : (
        <Bar
          key={`${seriesIndex}-${category}-${row}`}
          x={xOf(category) + (groupScale(seriesIndex) ?? 0)}
          y={Math.min(yScale(value), zeroY)}
          width={groupScale.bandwidth()}
          height={Math.abs(yScale(value) - zeroY)}
          style={{ fill: `var(--lq-chart-series-${seriesIndex + 1})` }}
        >
          <title>{`${category} · ${member.label} · ${member.values[row]}`}</title>
        </Bar>
      );
    }),
  );
}

function Lines({ frame }: { frame: Frame }) {
  const { series, categories, drawn, yScale, xOf } = frame;
  return series.map((member, seriesIndex) => {
    const mark = chartSeriesMarks[seriesIndex];
    const colour = `var(--lq-chart-series-${seriesIndex + 1})`;
    const points = categories.map((category, row) => {
      const value = drawn[seriesIndex]?.[row] ?? null;
      return { category, x: xOf(category), y: value === null ? null : yScale(value), row };
    });
    return (
      <g key={`${member.label}-${seriesIndex}`} style={{ color: colour }}>
        <LinePath
          data={points}
          x={(point) => point.x}
          // The 0 is never drawn: `defined` leaves such a point out.
          y={(point) => point.y ?? 0}
          defined={(point) => point.y !== null}
          fill="none"
          style={{
            stroke: colour,
            strokeWidth: mark?.strokeWidth,
            strokeDasharray: mark?.dashArray,
          }}
        />
        {points.map(({ category, x, y, row }) =>
          y === null ? null : (
            <MarkerGlyph
              key={category + row}
              marker={mark?.marker ?? 'circle'}
              x={x}
              y={y}
              radius={MARKER_RADIUS}
            >
              <title>{`${category} · ${member.label} · ${member.values[row]}`}</title>
            </MarkerGlyph>
          ),
        )}
      </g>
    );
  });
}

/** Below the point, or where the axis and the target's label leave the value free to read. */
function lastValueY({ innerHeight, yScale, targetNumber }: Frame, pointY: number): number {
  const below = pointY + LAST_VALUE_BELOW;
  const above = pointY - LAST_VALUE_ABOVE;
  const targetY = targetNumber === undefined ? undefined : yScale(targetNumber);
  if (
    targetY === undefined ||
    targetY <= pointY + TARGET_LINE_AT_POINT ||
    targetY >= below + TARGET_LABEL_ROOM
  ) {
    return below > innerHeight ? above : below;
  }
  const aboveTargetLabel = Math.min(above, targetY - TARGET_LABEL_ROOM);
  const isCutOffAtTop = aboveTargetLabel < 0;
  return isCutOffAtTop ? targetY + LAST_VALUE_BELOW : aboveTargetLabel;
}

/** Each value ends at its point, so that it stays inside the drawing. */
function LastValues({ frame }: { frame: Frame }) {
  const { series, categories, drawn, yScale, xOf } = frame;
  return series.map((member, seriesIndex) => {
    const lastPoint = categories
      .flatMap((category, row) => {
        const value = drawn[seriesIndex]?.[row] ?? null;
        return value === null ? [] : [{ category, value, label: member.values[row] }];
      })
      .at(-1);
    if (!lastPoint) {
      return null;
    }
    return (
      <text
        key={`${member.label}-${seriesIndex}`}
        className="lq-trend-last-value"
        x={xOf(lastPoint.category)}
        y={lastValueY(frame, yScale(lastPoint.value))}
        textAnchor="end"
      >
        {lastPoint.label}
      </text>
    );
  });
}

function TargetLine({ frame, target }: { frame: Frame; target: TrendTarget }) {
  const y = frame.yScale(frame.targetNumber ?? 0);
  return (
    <g>
      <line
        className="lq-trend-target"
        x1={0}
        x2={frame.innerWidth}
        y1={y}
        y2={y}
        strokeDasharray={TARGET_DASH}
      />
      <text
        className="lq-trend-target-label"
        x={frame.innerWidth}
        y={y - TARGET_LABEL_GAP}
        textAnchor="end"
      >
        {target.label}
      </text>
    </g>
  );
}

/** Lines with markers, or grouped columns, over a category axis, with an optional target line. */
export function TrendChart({
  name,
  kind,
  categories,
  series: givenSeries,
  target,
  lastValue,
  width: givenWidth,
  height = DEFAULT_HEIGHT,
}: TrendChartProps) {
  const t = useMessages();
  const [containerRef, measuredWidth] = useContainerWidth<HTMLDivElement>();
  const series = limitSeries(givenSeries, t('form.chart.other'));
  const width = givenWidth ?? (measuredWidth || DEFAULT_WIDTH);
  const frame = buildFrame({ series, categories, kind, target, width, height });
  const { yScale, innerWidth, innerHeight } = frame;
  const labelled = thinnedCategories(categories, Math.floor(innerWidth / MIN_LABEL_WIDTH));

  return (
    <div ref={containerRef} className="lq-trend-chart">
      <svg width={width} height={height} aria-hidden="true" focusable="false">
        <Group left={MARGIN.left} top={MARGIN.top}>
          {yScale.ticks(Y_TICKS).map((tick) => (
            <line
              key={tick}
              className="lq-trend-grid"
              x1={0}
              x2={innerWidth}
              y1={yScale(tick)}
              y2={yScale(tick)}
            />
          ))}
          <AxisLeft scale={yScale} numTicks={Y_TICKS} hideAxisLine hideTicks tickLength={0} />
          <AxisBottom
            top={innerHeight}
            scale={categoryScale(kind, categories, innerWidth)}
            tickValues={labelled}
            hideAxisLine
            hideTicks
            tickLength={0}
          />
          {kind === 'columns' ? <Columns frame={frame} /> : <Lines frame={frame} />}
          {kind === 'line' && lastValue === 'labelled' ? <LastValues frame={frame} /> : null}
          {target ? <TargetLine frame={frame} target={target} /> : null}
        </Group>
      </svg>
      {series.length > 1 ? (
        <ChartLegend
          items={series.map((member, index) => ({
            label: member.label,
            swatch: { series: index },
          }))}
        />
      ) : null}
      <ChartTable name={name} categories={categories} series={series} target={target} />
    </div>
  );
}
