import { act, cleanup, render } from '@testing-library/react';
import { theme } from 'antd';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider, type UiKitProviderProps } from './ui-provider';
import { useUiKit } from './use-ui';

type Listener = (event: { matches: boolean }) => void;

const originalMatchMedia = window.matchMedia;

function mockMedia({
  dark = false,
  reducedMotion = false,
}: {
  dark?: boolean;
  reducedMotion?: boolean;
}) {
  const listeners: Record<string, Listener[]> = {};
  const state: Record<string, boolean> = {
    '(prefers-color-scheme: dark)': dark,
    '(prefers-reduced-motion: reduce)': reducedMotion,
  };
  window.matchMedia = ((query: string) => {
    return {
      get matches() {
        return state[query] ?? false;
      },
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener(_type: string, listener: Listener) {
        (listeners[query] ??= []).push(listener);
      },
      removeEventListener(_type: string, listener: Listener) {
        listeners[query] = (listeners[query] ?? []).filter((l) => l !== listener);
      },
      dispatchEvent: () => false,
    } as unknown as MediaQueryList;
  }) as typeof window.matchMedia;
  return {
    fire(query: string, matches: boolean) {
      state[query] = matches;
      for (const l of listeners[query] ?? []) l({ matches });
    },
  };
}

function TokenProbe() {
  const { token } = theme.useToken();
  return (
    <div
      data-testid="probe"
      data-bg={token.colorBgContainer}
      data-control-height={token.controlHeight}
      data-motion={String(token.motion)}
    />
  );
}

function KitProbe({ testId = 'kit' }: { testId?: string }) {
  const { colorScheme, density, timeZone, motion } = useUiKit();
  return (
    <div
      data-testid={testId}
      data-scheme={colorScheme}
      data-density={density}
      data-time-zone={timeZone}
      data-motion={String(motion)}
    />
  );
}

function renderProvider(props: Partial<UiKitProviderProps> = {}) {
  const view = render(
    <UiKitProvider {...props}>
      <TokenProbe />
      <KitProbe />
    </UiKitProvider>,
  );
  const root = view.container.querySelector('.lq-root') as HTMLElement;
  const probe = view.getByTestId('probe');
  return { root, probe, kit: view.getByTestId('kit') };
}

afterEach(() => {
  cleanup();
  window.matchMedia = originalMatchMedia;
});

function documentLook() {
  return {
    colorScheme: document.documentElement.style.colorScheme,
    background: document.body.style.backgroundColor,
    color: document.body.style.color,
  };
}

describe('UiKitProvider', () => {
  it('follows the operating system dark setting', () => {
    mockMedia({ dark: true });
    const { root, probe } = renderProvider();
    expect(root.getAttribute('data-color-scheme')).toBe('dark');
    expect(root.style.getPropertyValue('--lq-surface')).toBe('#192C30');
    expect(probe.getAttribute('data-bg')).toBe('#192C30');
  });

  it('updates when the operating system setting changes', () => {
    const media = mockMedia({ dark: false });
    const { root } = renderProvider();
    expect(root.getAttribute('data-color-scheme')).toBe('light');
    act(() => {
      media.fire('(prefers-color-scheme: dark)', true);
    });
    expect(root.getAttribute('data-color-scheme')).toBe('dark');
  });

  it('uses light when matchMedia never matches', () => {
    const { root } = renderProvider();
    expect(root.getAttribute('data-color-scheme')).toBe('light');
  });

  it('lets colorScheme force a scheme', () => {
    mockMedia({ dark: true });
    const { root } = renderProvider({ colorScheme: 'light' });
    expect(root.getAttribute('data-color-scheme')).toBe('light');
  });

  it('defaults to compact and switches to comfortable', () => {
    const compact = renderProvider();
    expect(compact.root.getAttribute('data-density')).toBe('compact');
    expect(compact.probe.getAttribute('data-control-height')).toBe('32');
    expect(compact.root.style.getPropertyValue('--lq-grid-row-height')).toBe('36px');

    cleanup();
    const comfortable = renderProvider({ density: 'comfortable' });
    expect(comfortable.root.getAttribute('data-density')).toBe('comfortable');
    expect(comfortable.probe.getAttribute('data-control-height')).toBe('36');
    expect(comfortable.root.style.getPropertyValue('--lq-grid-row-height')).toBe('44px');
  });

  it('turns motion off for reduced motion in dark', () => {
    mockMedia({ dark: true, reducedMotion: true });
    const { probe } = renderProvider();
    expect(probe.getAttribute('data-motion')).toBe('false');
  });

  it('renders dark from the first render when the operating system is dark', () => {
    mockMedia({ dark: true, reducedMotion: true });
    const seen: string[] = [];
    function FirstRender() {
      const { colorScheme, motion } = useUiKit();
      seen.push(`${colorScheme}:${String(motion)}`);
      return null;
    }
    render(
      <UiKitProvider>
        <FirstRender />
      </UiKitProvider>,
    );
    expect(seen[0]).toBe('dark:false');
  });

  it('paints the document in the scheme and restores it on unmount', () => {
    const view = render(
      <UiKitProvider colorScheme="dark">
        <KitProbe />
      </UiKitProvider>,
    );
    expect(documentLook()).toEqual({
      colorScheme: 'dark',
      background: 'rgb(17, 31, 34)',
      color: 'rgb(234, 242, 243)',
    });
    view.rerender(
      <UiKitProvider colorScheme="light">
        <KitProbe />
      </UiKitProvider>,
    );
    expect(documentLook()).toEqual({
      colorScheme: 'light',
      background: 'rgb(250, 250, 250)',
      color: 'rgb(40, 55, 57)',
    });
    view.unmount();
    expect(documentLook()).toEqual({ colorScheme: '', background: '', color: '' });
  });

  it('lets a nested provider inherit what it is not given', () => {
    mockMedia({ dark: false });
    const view = render(
      <UiKitProvider timeZone="Asia/Kolkata" colorScheme="dark">
        <UiKitProvider density="comfortable">
          <TokenProbe />
          <KitProbe testId="inner" />
        </UiKitProvider>
      </UiKitProvider>,
    );
    const inner = view.getByTestId('inner');
    expect(inner.getAttribute('data-time-zone')).toBe('Asia/Kolkata');
    expect(inner.getAttribute('data-scheme')).toBe('dark');
    expect(inner.getAttribute('data-density')).toBe('comfortable');
    const probe = view.getByTestId('probe');
    expect(probe.getAttribute('data-bg')).toBe('#192C30');
    expect(probe.getAttribute('data-control-height')).toBe('36');
    const roots = view.container.querySelectorAll('.lq-root');
    expect(roots).toHaveLength(2);
    expect((roots[1] as HTMLElement).style.getPropertyValue('--lq-grid-row-height')).toBe('44px');
  });

  it('keeps document changes to the outermost provider', () => {
    const view = render(
      <UiKitProvider colorScheme="light">
        <UiKitProvider colorScheme="dark">
          <KitProbe />
        </UiKitProvider>
      </UiKitProvider>,
    );
    expect(view.getByTestId('kit').getAttribute('data-scheme')).toBe('dark');
    expect(documentLook().colorScheme).toBe('light');
  });

  it('accepts spacious and shares it through useUiKit', () => {
    const { root, probe, kit } = renderProvider({ density: 'spacious' });
    expect(kit.getAttribute('data-density')).toBe('spacious');
    expect(root.getAttribute('data-density')).toBe('spacious');
    expect(probe.getAttribute('data-control-height')).toBe('48');
    expect(root.style.getPropertyValue('--lq-grid-row-height')).toBe('56px');
  });

  it('shares the resolved scheme and density through useUiKit', () => {
    const { kit } = renderProvider({ colorScheme: 'dark', density: 'comfortable' });
    expect(kit.getAttribute('data-scheme')).toBe('dark');
    expect(kit.getAttribute('data-density')).toBe('comfortable');
  });
});
