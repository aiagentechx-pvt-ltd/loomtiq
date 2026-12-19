import { cleanup, render, screen } from '@testing-library/react';
import { theme } from 'antd';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { loomtiqTheme, type ColorScheme } from '../theme/palette';
import { DirectionChip, ToneChip, type StatusShape } from './chips';
import { StatusChip } from './controls';

afterEach(cleanup);

const wrap = (node: React.ReactNode, scheme: ColorScheme = 'light') =>
  render(
    <UiKitProvider colorScheme={scheme} density="compact">
      {node}
    </UiKitProvider>,
  );

const statuses = [
  { word: 'OK', tone: 'success', shape: 'circle' },
  { word: 'Warning', tone: 'warning', shape: 'triangle' },
  { word: 'Defect', tone: 'error', shape: 'diamond' },
  { word: 'Stopped', tone: 'error', shape: 'octagon' },
  { word: 'In progress', tone: 'primary', shape: 'square' },
  { word: 'Idle', tone: 'neutral', shape: 'dashed' },
] as const satisfies readonly {
  word: string;
  tone: 'success' | 'warning' | 'error' | 'primary' | 'neutral';
  shape: StatusShape;
}[];

describe('ToneChip', () => {
  it.each(['light', 'dark'] as const)(
    '#555 TC1 uses the tone strong text on its soft fill with its border in %s, with no shape and no status role',
    (scheme) => {
      const { container } = wrap(<ToneChip tone="indigo">Allocated</ToneChip>, scheme);
      const tone = loomtiqTheme[scheme].tones.indigo;
      const chip = screen.getByText('Allocated');
      expect(chip).toHaveStyle({
        color: tone.strong,
        backgroundColor: tone.soft,
        borderColor: tone.border,
      });
      expect(container.querySelector('svg')).toBeNull();
      expect(container.querySelector('[data-status-shape]')).toBeNull();
      expect(screen.queryByRole('status')).toBeNull();
    },
  );
});

describe('StatusChip shapes', () => {
  it.each(statuses)(
    '#555 TC2 $word shows its word beside a $shape shape hidden from assistive tech',
    ({ word, tone, shape }) => {
      const { container } = wrap(
        <StatusChip tone={tone} shape={shape}>
          {word}
        </StatusChip>,
      );
      expect(screen.getByText(word)).toBeInTheDocument();
      const mark = container.querySelector(`svg[data-status-shape="${shape}"]`);
      expect(mark).not.toBeNull();
      expect(mark).toHaveAttribute('aria-hidden', 'true');
      expect(screen.queryByRole('img')).toBeNull();
    },
  );

  it('#555 TC2 draws the shape instead of the dot when both are given', () => {
    const { container } = wrap(
      <StatusChip tone="warning" shape="triangle" dot>
        Warning
      </StatusChip>,
    );
    expect(container.querySelectorAll('svg')).toHaveLength(1);
    expect(container.querySelectorAll('span[aria-hidden="true"]')).toHaveLength(0);
  });

  it('#555 TC2 draws no shape when none is asked for', () => {
    const { container } = wrap(<StatusChip tone="success">Active</StatusChip>);
    expect(container.querySelector('svg')).toBeNull();
  });
});

describe('KIT-12b status pills', () => {
  const pill = { borderRadius: '999px', fontWeight: '800' };

  it('KIT-12b TC1 a status chip is a pill at weight 800 with its word and the tone fill kept', () => {
    wrap(<StatusChip tone="success">Active</StatusChip>);
    const chip = screen.getByText('Active');
    expect(chip).toHaveStyle(pill);
    expect(chip).toHaveClass('ant-tag-success');
    expect(chip.style.backgroundColor).toBe('');
  });

  it('KIT-12b TC1 a status chip is 12px at compact density, from the small font size', () => {
    let small = 0;
    function Probe() {
      small = theme.useToken().token.fontSizeSM;
      return null;
    }
    wrap(
      <>
        <Probe />
        <StatusChip tone="success">Active</StatusChip>
      </>,
    );
    const chip = screen.getByText('Active');
    expect(small).toBe(12);
    expect(chip.style.fontSize).toBe('');
  });

  it.each([
    { name: 'a dot', props: { dot: true } },
    { name: 'a shape', props: { shape: 'triangle' } },
  ] as const)('KIT-12b TC1 a status chip with $name is the same pill', ({ props }) => {
    wrap(
      <StatusChip tone="warning" {...props}>
        Late
      </StatusChip>,
    );
    expect(screen.getByText('Late')).toHaveStyle(pill);
  });

  it.each(['light', 'dark'] as const)(
    'KIT-12b TC2 a tone chip is the same pill and keeps its strong text, soft fill and border in %s',
    (scheme) => {
      wrap(<ToneChip tone="teal">Plant</ToneChip>, scheme);
      const tone = loomtiqTheme[scheme].tones.teal;
      expect(screen.getByText('Plant')).toHaveStyle({
        ...pill,
        color: tone.strong,
        backgroundColor: tone.soft,
        borderColor: tone.border,
      });
    },
  );
});

describe('DirectionChip', () => {
  it.each([
    { direction: 'in', word: 'In' },
    { direction: 'out', word: 'Out' },
  ] as const)(
    '#555 shows $word with an arrow hidden from assistive tech',
    ({ direction, word }) => {
      const { container } = wrap(<DirectionChip direction={direction} />);
      expect(screen.getByText(word)).toBeInTheDocument();
      expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
      expect(container.querySelector('[data-status-shape]')).toBeNull();
    },
  );
});
