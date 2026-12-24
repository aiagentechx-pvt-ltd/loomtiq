import { Avatar, Flex, theme } from 'antd';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import { UiKitProvider } from '../../../provider/ui-provider';
import { shellMetrics } from '../../../theme/shell-metrics';
import { BrandMark } from '../../glyphs';
import { SearchTrigger } from '../../header';
import { ShellFrame } from '../../shell-frame';
import type { LayoutConfig } from '../config';
import { useSchemeOf } from '../layout-provider';
import type { RailFootActions } from '../parts/types';
import {
  SamplePage,
  sampleNavigation,
  sampleOpenScreens,
  sampleSelectedKey,
  type PreviewScreen,
} from './sample';

const stage = { width: 1280, height: 800 } as const;

/** The picture never shrinks below this share of its own size, whatever the window. */
const minScale = 0.4;

/** The picture never grows past its own size. Without a height budget only the width limits it. */
const scaleFor = (width: number, budget?: number) => {
  const byWidth = width / stage.width;
  if (budget === undefined) {
    return Math.min(1, byWidth);
  }
  return Math.min(1, byWidth, Math.max(minScale, budget / stage.height));
};

/** The closest ancestor that scrolls vertically, or null when the window does. */
function scrollParent(node: HTMLElement): HTMLElement | null {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    const { overflowY } = getComputedStyle(parent);
    if (overflowY === 'auto' || overflowY === 'scroll') {
      return parent;
    }
  }
  return null;
}

export interface LayoutPreviewProps {
  config: LayoutConfig;
  screen: PreviewScreen;
  /** What the picture shows, for assistive technology. */
  description: string;
  /**
   * Also limit the scale so the whole picture fits in the room below it, in its scroll container
   * or the window. Leave it off when the page scrolls to the picture instead.
   */
  fitHeight?: boolean;
}

/** The foot of the rail in the picture. The stage is inert, so nothing in it can be pressed. */
function sampleFoot(dark: boolean, floorView: boolean): RailFootActions {
  const nothing = () => undefined;
  return {
    dark,
    onToggleTheme: nothing,
    floorView,
    onToggleFloorView: nothing,
    onShortcuts: nothing,
  };
}

/** The end of a static header: the search button and an avatar. Nothing in it opens or navigates. */
function SampleHeaderEnd() {
  const { token } = theme.useToken();
  return (
    <Flex align="center" gap={token.size} style={{ flex: 1, minWidth: 0 }}>
      <SearchTrigger />
      <Avatar
        size={shellMetrics.avatar}
        style={{ background: 'var(--lq-chrome-marker)', color: 'var(--lq-chrome-on-marker)' }}
      >
        PN
      </Avatar>
    </Flex>
  );
}

/**
 * The shell, drawn small from a layout config. It is the real `ShellFrame` in preview mode, on a
 * fixed 1280 x 800 stage scaled to the width it is given (and, with `fitHeight`, to the room below it), so it cannot drift from what Save
 * produces. The stage is inert and hidden from assistive technology; the wrapper is the picture.
 */
export function LayoutPreview({
  config,
  screen,
  description,
  fitHeight = false,
}: LayoutPreviewProps): ReactElement {
  const { token } = theme.useToken();
  const scheme = useSchemeOf(config.theme);
  const gap = token.size;
  const wrapper = useRef<HTMLDivElement>(null);
  // Without a layout engine (a test, an old browser) the stage stays at full size.
  const [scale, setScale] = useState(1);
  const measure = useCallback(
    (width: number) => {
      const node = wrapper.current;
      if (!node || width <= 0) {
        return;
      }
      let budget: number | undefined;
      if (fitHeight) {
        const bottom = scrollParent(node)?.getBoundingClientRect().bottom ?? window.innerHeight;
        budget = bottom - node.getBoundingClientRect().top - gap;
      }
      setScale(scaleFor(width, budget));
    },
    [fitHeight, gap],
  );
  // Measured before the first paint, so the wrapper does not start 800px tall and then jump.
  useLayoutEffect(() => {
    measure(wrapper.current?.getBoundingClientRect().width ?? 0);
  }, [measure]);
  useEffect(() => {
    const node = wrapper.current;
    if (!node) {
      return undefined;
    }
    const remeasure = () => measure(node.getBoundingClientRect().width);
    window.addEventListener('resize', remeasure);
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(([entry]) => measure(entry?.contentRect.width ?? 0));
    observer?.observe(node);
    return () => {
      window.removeEventListener('resize', remeasure);
      observer?.disconnect();
    };
  }, [measure]);

  return (
    <div
      ref={wrapper}
      role="img"
      aria-label={description}
      style={{ width: '100%', height: stage.height * scale, overflow: 'hidden' }}
    >
      <div
        inert
        aria-hidden="true"
        style={{
          width: stage.width,
          height: stage.height,
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
          overflow: 'hidden',
          display: 'grid',
          gridTemplateRows: '100%',
        }}
      >
        <UiKitProvider colorScheme={scheme} density={config.density}>
          <ShellFrame
            preview
            config={config}
            navigation={sampleNavigation}
            selectedKey={sampleSelectedKey(screen)}
            onNavigate={() => undefined}
            onConfigChange={() => undefined}
            openScreens={sampleOpenScreens}
            header={<BrandMark />}
            headerEnd={<SampleHeaderEnd />}
            railFoot={sampleFoot(scheme === 'dark', config.density === 'floor')}
          >
            <SamplePage screen={screen} />
          </ShellFrame>
        </UiKitProvider>
      </div>
    </div>
  );
}
