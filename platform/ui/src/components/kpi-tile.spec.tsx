import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { theme } from 'antd';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Density } from '../theme/palette';
import { UiKitProvider } from '../provider/ui-provider';
import { buildTheme } from '../theme/themes';
import { KpiTile, KpiTiles } from './kpi-tile';

afterEach(cleanup);

const wrap = (
  node: React.ReactNode,
  scheme: 'light' | 'dark' = 'light',
  density: Density = 'compact',
) =>
  render(
    <UiKitProvider colorScheme={scheme} density={density}>
      {node}
    </UiKitProvider>,
  );

describe('KpiTile', () => {
  it('#559 TC2 draws the value at the figure weight', () => {
    wrap(<KpiTile label="Open tasks" value="21" detail="6 urgent" />);
    expect(screen.getByText('21')).toHaveStyle({ fontWeight: 'var(--lq-font-weight-figure)' });
  });

  it('INV-T10 TC1 is one button named by its label and value, and Enter and click call it once each', async () => {
    const onOpen = vi.fn();
    const user = userEvent.setup();
    wrap(<KpiTile label="Open tasks" value="21" detail="6 urgent" onOpen={onOpen} />);

    const tile = screen.getByRole('button', { name: /Open tasks.*21/ });
    await user.click(tile);
    expect(onOpen).toHaveBeenCalledTimes(1);

    tile.focus();
    await user.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it('INV-T10 TC1 is one link when it has an href', () => {
    wrap(<KpiTile label="Open tasks" value="21" href="/tasks" />);
    expect(screen.getByRole('link', { name: /Open tasks.*21/ })).toHaveAttribute('href', '/tasks');
  });

  it('INV-T10 TC1 is not focusable without an href or a handler', async () => {
    const user = userEvent.setup();
    wrap(<KpiTile label="Open tasks" value="21" detail="6 urgent" />);

    await user.tab();

    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('Open tasks')).not.toHaveFocus();
    expect(screen.getByText('6 urgent')).toBeInTheDocument();
  });

  it('draws the tone dot hidden from assistive tech, and none without a tone', () => {
    const { container } = wrap(
      <KpiTiles>
        <KpiTile label="Tone" value="1" tone="teal" />
        <KpiTile label="Plain" value="2" />
      </KpiTiles>,
    );
    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(1);
  });

  it('KIT-T01 TC1 has no meter image without a meter', () => {
    wrap(<KpiTile label="Open tasks" value="21" detail="6 urgent" />);
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('KIT-T01 TC2 names a used meter and fills to the percent with the figure still visible', () => {
    wrap(
      <KpiTile
        label="Packages scanned"
        value="74 / 120"
        meter={{ percent: 62, measure: 'used' }}
      />,
    );
    const bar = screen.getByRole('img', { name: '62% used' });
    expect(bar.querySelector('span')).toHaveStyle({ width: '62%' });
    expect(screen.getByText('74 / 120')).toBeVisible();
  });

  it('KIT-T01 TC3 clamps and rounds the meter name and fill', () => {
    const { rerender } = wrap(
      <KpiTile label="Full" value="130" meter={{ percent: 130, measure: 'used' }} />,
    );
    expect(screen.getByRole('img', { name: '100% used' }).querySelector('span')).toHaveStyle({
      width: '100%',
    });

    rerender(
      <UiKitProvider>
        <KpiTile label="Empty" value="0" meter={{ percent: -5, measure: 'used' }} />
      </UiKitProvider>,
    );
    expect(screen.getByRole('img', { name: '0% used' }).querySelector('span')).toHaveStyle({
      width: '0%',
    });

    rerender(
      <UiKitProvider>
        <KpiTile label="Packages" value="40 / 120" meter={{ percent: 33.4, measure: 'done' }} />
      </UiKitProvider>,
    );
    expect(screen.getByRole('img', { name: '33% done' })).toBeInTheDocument();
  });

  it('KIT-T01 TC4 marks data-full at or over the limit, never without a limit', () => {
    const { rerender } = wrap(
      <KpiTile
        label="At limit"
        value="100"
        meter={{ percent: 100, measure: 'used', limit: 100 }}
      />,
    );
    expect(screen.getByRole('img')).toHaveAttribute('data-full');

    rerender(
      <UiKitProvider>
        <KpiTile label="Over" value="90" meter={{ percent: 90, measure: 'used', limit: 85 }} />
      </UiKitProvider>,
    );
    expect(screen.getByRole('img')).toHaveAttribute('data-full');

    rerender(
      <UiKitProvider>
        <KpiTile label="Under" value="80" meter={{ percent: 80, measure: 'used', limit: 85 }} />
      </UiKitProvider>,
    );
    expect(screen.getByRole('img')).not.toHaveAttribute('data-full');

    rerender(
      <UiKitProvider>
        <KpiTile label="No limit" value="120" meter={{ percent: 120, measure: 'used' }} />
      </UiKitProvider>,
    );
    expect(screen.getByRole('img')).not.toHaveAttribute('data-full');
  });

  it('KIT-T01 TC5 draws no bar for NaN or Infinity and keeps the figure', () => {
    const { rerender } = wrap(
      <KpiTile label="Missing" value="—" meter={{ percent: Number.NaN, measure: 'used' }} />,
    );
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('—')).toBeVisible();

    rerender(
      <UiKitProvider>
        <KpiTile
          label="Missing"
          value="—"
          meter={{ percent: Number.POSITIVE_INFINITY, measure: 'done' }}
        />
      </UiKitProvider>,
    );
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('—')).toBeVisible();
  });

  it('KIT-T01 TC6 joins the meter name into a link tile name', () => {
    wrap(
      <KpiTile
        label="Packages loaded"
        value="40 / 120"
        href="#lots"
        meter={{ percent: 33, measure: 'done' }}
      />,
    );
    expect(
      screen.getByRole('link', { name: /Packages loaded.*40 \/ 120.*33% done/ }),
    ).toBeInTheDocument();
  });

  it.each(['compact', 'comfortable', 'spacious'] as const)(
    '#543 TC1 draws the value at 24px in %s density',
    (density) => {
      wrap(<KpiTile label="Open tasks" value="21" detail="6 urgent" />, 'light', density);
      expect(screen.getByText('21').parentElement).toHaveStyle({ fontSize: '24px' });
    },
  );

  it('#543 TC2 draws delta with a hidden direction word and a tone colour, not colour alone', () => {
    wrap(
      <KpiTiles>
        <KpiTile
          label="GRNs confirmed"
          value="78%"
          delta={{ direction: 'up', text: '6 pts', tone: 'positive' }}
        />
        <KpiTile
          label="Supplier OTIF"
          value="82%"
          delta={{ direction: 'down', text: '3 pts', tone: 'negative' }}
        />
      </KpiTiles>,
    );
    expect(screen.getByText('▲')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('▼')).toHaveAttribute('aria-hidden', 'true');
    const upLine = screen.getByText(/6 pts/);
    const downLine = screen.getByText(/3 pts/);
    expect(within(upLine).getByText('Up')).toHaveClass('lq-sr-only');
    expect(within(downLine).getByText('Down')).toHaveClass('lq-sr-only');
    expect(upLine).toHaveTextContent('6 pts');
    expect(downLine).toHaveTextContent('3 pts');
    const token = theme.getDesignToken(buildTheme('light', 'compact'));
    expect(upLine).toHaveStyle({
      color: token.colorSuccessText,
      fontWeight: 'var(--lq-font-weight-emphasis)',
    });
    expect(downLine).toHaveStyle({
      color: token.colorErrorText,
      fontWeight: 'var(--lq-font-weight-emphasis)',
    });
  });

  it('#771 TC5 draws the label, the unit and a toned detail line at the emphasis weight', () => {
    wrap(
      <KpiTile
        label="Bins used"
        value="96"
        suffix="/ 120"
        detail="4 bins over"
        detailTone="negative"
      />,
    );
    for (const text of ['Bins used', '/ 120', '4 bins over']) {
      expect(screen.getByText(text)).toHaveStyle({ fontWeight: 'var(--lq-font-weight-emphasis)' });
    }
  });

  it('#543 TC3 draws suffix, a negative value and an icon well beside the label', () => {
    const { container } = wrap(
      <KpiTiles>
        <KpiTile label="Plain" value="98.1%" />
        <KpiTile
          label="Packages loaded"
          value="40"
          suffix="/ 120"
          valueTone="negative"
          icon="tray-check"
        />
      </KpiTiles>,
    );
    const token = theme.getDesignToken(buildTheme('light', 'compact'));
    expect(screen.getByText('98.1%').parentElement).toHaveStyle({ color: token.colorText });
    expect(screen.getByText('40').parentElement).toHaveStyle({
      fontSize: '24px',
      color: token.colorErrorText,
    });
    expect(screen.getByText('/ 120')).toHaveStyle({ color: token.colorTextSecondary });
    const wells = container.querySelectorAll('.lq-kpi-well');
    expect(wells).toHaveLength(1);
    expect(wells[0]?.querySelector('svg')).not.toBeNull();
  });

  it.each(['light', 'dark'] as const)(
    'KIT-12c TC1 paints an error detail line in the error text colour and keeps the value at 24/900 in %s',
    (scheme) => {
      wrap(
        <KpiTile label="Receipts" value="3" detail="2 with discrepancies" detailTone="negative" />,
        scheme,
      );
      const token = theme.getDesignToken(buildTheme(scheme, 'compact'));
      expect(screen.getByText('2 with discrepancies')).toHaveStyle({ color: token.colorErrorText });
      expect(screen.getByText('3')).toHaveStyle({ fontWeight: 'var(--lq-font-weight-figure)' });
      expect(screen.getByText('3').parentElement).toHaveStyle({ fontSize: '24px' });
    },
  );

  it.each(['light', 'dark'] as const)(
    'KIT-12c TC2 paints a success detail line in the success text colour in %s',
    (scheme) => {
      wrap(
        <KpiTile label="Receipts" value="9" detail="all matched" detailTone="positive" />,
        scheme,
      );
      const token = theme.getDesignToken(buildTheme(scheme, 'compact'));
      expect(screen.getByText('all matched')).toHaveStyle({ color: token.colorSuccessText });
    },
  );

  it('KIT-12c TC3 keeps the secondary colour on a detail line without a tone', () => {
    wrap(<KpiTile label="Receipts" value="9" detail="6 urgent" />);
    const token = theme.getDesignToken(buildTheme('light', 'compact'));
    expect(screen.getByText('6 urgent')).toHaveStyle({ color: token.colorTextSecondary });
  });

  it.each(['light', 'dark'] as const)('KIT-T01 TC7 has no axe violations in %s', async (scheme) => {
    const { container } = wrap(
      <KpiTile
        label="Packages loaded"
        value="40 / 120"
        detail="33% · 80 to go"
        meter={{ percent: 33, measure: 'done', limit: 30 }}
      />,
      scheme,
    );
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
