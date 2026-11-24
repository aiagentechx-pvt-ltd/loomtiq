import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { lazy } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../../provider/ui-provider';
import { installViewport } from '../../test/viewport';
import type { HomeWidget } from './model';
import { effectiveSpan, WidgetFrame } from './widget-frame';

function widget(id: string, component: HomeWidget['component']): HomeWidget {
  return { id, labelKey: 'shell.home.context', screenKey: null, defaultSpan: 4, component };
}

const fine = widget('fine', () => <button type="button">Fine content</button>);
// Region names come from the label, so a second label tells two frames apart.
const broken: HomeWidget = {
  ...widget('broken', () => {
    throw new Error('boom');
  }),
  labelKey: 'shell.home.screens',
};

let viewport: ReturnType<typeof installViewport> | undefined;

beforeEach(() => {
  viewport = installViewport(1280);
});

afterEach(() => {
  cleanup();
  viewport?.restore();
  vi.restoreAllMocks();
});

function renderIn(ui: React.ReactNode) {
  return render(<UiKitProvider timeZone="Asia/Kolkata">{ui}</UiKitProvider>);
}

describe('effectiveSpan', () => {
  it('follows the breakpoints', () => {
    expect(effectiveSpan(3, {})).toBe(12);
    expect(effectiveSpan(3, { md: true })).toBe(6);
    expect(effectiveSpan(7, { md: true })).toBe(12);
    expect(effectiveSpan(3, { md: true, xl: true })).toBe(3);
    expect(effectiveSpan(8, { md: true, xl: true })).toBe(8);
  });
});

describe('WidgetFrame', () => {
  it('draws the span for the viewport', () => {
    for (const [width, expected] of [
      [375, 'span 12'],
      [768, 'span 6'],
      [1280, 'span 4'],
    ] as const) {
      viewport?.restore();
      viewport = installViewport(width);
      const { unmount } = renderIn(<WidgetFrame widget={fine} span={4} customising={false} />);
      expect(screen.getByRole('region', { name: 'Where you are working' }).style.gridColumn).toBe(
        expected,
      );
      unmount();
    }
  });

  it('one failing widget shows Did not load in its own region only', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderIn(
      <div style={{ display: 'grid' }}>
        <WidgetFrame widget={broken} span={4} customising={false} />
        <WidgetFrame widget={fine} span={4} customising={false} />
      </div>,
    );
    const bad = screen.getByRole('region', { name: 'Your screens' });
    expect(within(bad).getByText('Did not load')).toBeTruthy();
    expect(within(bad).getByRole('button', { name: 'Try again' })).toBeTruthy();
    const good = screen.getByRole('region', { name: 'Where you are working' });
    expect(within(good).getByText('Fine content')).toBeTruthy();
    expect(within(good).queryByText('Did not load')).toBeNull();
  });

  it('Try again remounts the widget', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let failing = true;
    const flaky = widget('flaky', () => {
      if (failing) {
        throw new Error('once');
      }
      return <p>Recovered</p>;
    });
    const onReset = vi.fn(() => {
      failing = false;
    });
    renderIn(<WidgetFrame widget={flaky} span={4} customising={false} onReset={onReset} />);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Recovered')).toBeTruthy();
    expect(screen.queryByText('Did not load')).toBeNull();
  });

  it('shows the remove control only in Customise mode', async () => {
    const onRemove = vi.fn();
    const { rerender } = renderIn(<WidgetFrame widget={fine} span={4} customising={false} />);
    expect(screen.queryByRole('button', { name: 'Remove Where you are working' })).toBeNull();
    rerender(
      <UiKitProvider timeZone="Asia/Kolkata">
        <WidgetFrame widget={fine} span={4} customising onRemove={onRemove} />
      </UiKitProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Remove Where you are working' }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('makes the body inert in Customise mode', () => {
    renderIn(<WidgetFrame widget={fine} span={4} customising />);
    const body = screen.getByText('Fine content').closest('[inert]');
    expect(body).not.toBeNull();
    expect(body?.className).toContain('lq-home-tile-body--dimmed');
  });

  it('leaves the body live outside Customise mode', () => {
    renderIn(<WidgetFrame widget={fine} span={4} customising={false} />);
    expect(screen.getByText('Fine content').closest('[inert]')).toBeNull();
  });

  it('a flush widget runs to the card edges; any other is inset', () => {
    const body = () => screen.getByText('Fine content').parentElement?.parentElement;
    renderIn(<WidgetFrame widget={{ ...fine, flush: true }} span={4} customising={false} />);
    expect(body()?.style.padding).toBe('0px');
    cleanup();
    renderIn(<WidgetFrame widget={fine} span={4} customising={false} />);
    expect(body()?.style.padding).not.toBe('0px');
  });

  it('loading draws the title and a skeleton, not the component', () => {
    renderIn(<WidgetFrame widget={fine} span={4} customising={false} loading />);
    const region = screen.getByRole('region', { name: 'Where you are working' });
    expect(region.querySelector('.ant-skeleton')).not.toBeNull();
    expect(within(region).queryByText('Fine content')).toBeNull();
  });

  it('shows a skeleton while a lazy widget loads', () => {
    const pending = widget(
      'lazy',
      lazy(() => new Promise<never>(() => {})),
    );
    renderIn(<WidgetFrame widget={pending} span={4} customising={false} />);
    const region = screen.getByRole('region', { name: 'Where you are working' });
    expect(region.querySelector('.ant-skeleton')).not.toBeNull();
  });
});
