import { ConfigProvider, Flex, theme } from 'antd';
import { useMemo, type CSSProperties } from 'react';
import { useMessages, useUiKit } from '../../../provider/use-ui';
import { chromeVars } from '../../../theme/extra';
import { chromeSet } from '../../../theme/palette';
import { shellMetrics } from '../../../theme/shell-metrics';
import { buildChromeTheme } from '../../../theme/themes';
import { RailItemList, railWidthStyle } from './rail-g';
import type { NavPartProps } from './types';

function railShellStyle(options: {
  rail: NavPartProps['rail'];
  side: NavPartProps['side'];
  inDrawer: boolean | undefined;
  onPage: boolean;
  colour: NavPartProps['colour'];
  colorScheme: ReturnType<typeof useUiKit>['colorScheme'];
  token: ReturnType<typeof theme.useToken>['token'];
  iconsWidth: number;
}): CSSProperties {
  const { rail, side, inDrawer, onPage, colour, colorScheme, token, iconsWidth } = options;
  return {
    flex: 'none',
    ...railWidthStyle(rail, iconsWidth),
    boxSizing: 'border-box',
    padding: `${shellMetrics.railPaddingBlock}px ${shellMetrics.railPaddingInline}px`,
    background: onPage ? token.colorBgLayout : token.colorBgContainer,
    ...(onPage ? {} : chromeVars(chromeSet(colour, colorScheme))),
    ...(inDrawer
      ? {}
      : { boxShadow: `inset ${side === 'start' ? -1 : 1}px 0 0 var(--lq-chrome-border)` }),
  };
}

/** The module switcher: one button per module, labelled or icons only. */
function RailBody(props: NavPartProps & { onPage: boolean }) {
  const { rail, colour, side, inDrawer, onPage, chrome } = props;
  const t = useMessages();
  const { token } = theme.useToken();
  const { colorScheme } = useUiKit();
  const iconsWidth = chrome?.railIconsWidth ?? shellMetrics.railIconsWidth;
  const itemMinHeight = chrome?.railItemMinHeight ?? shellMetrics.railItemMinHeight;
  const markerWidth = chrome?.railMarkerWidth ?? shellMetrics.railMarkerWidth;

  return (
    <Flex
      component="nav"
      aria-label={t('shell.nav.label')}
      className={onPage ? 'lq-frame-rail' : 'lq-frame-rail lq-chrome'}
      style={railShellStyle({
        rail,
        side,
        inDrawer,
        onPage,
        colour,
        colorScheme,
        token,
        iconsWidth,
      })}
    >
      <Flex
        component="ul"
        vertical
        gap={token.sizeXXS}
        style={{ flex: 1, margin: 0, padding: 0, listStyle: 'none' }}
      >
        <RailItemList {...props} itemMinHeight={itemMinHeight} markerWidth={markerWidth} />
      </Flex>
    </Flex>
  );
}

export function RailPart(props: NavPartProps) {
  const { colorScheme, density, motion } = useUiKit();
  const { colour: railColour, inDrawer } = props;
  // In the drawer, cloud keeps the page theme and every other colour reads as Ink.
  const colour = inDrawer && railColour !== 'cloud' ? 'ink' : railColour;
  const chromeTheme = useMemo(
    () => buildChromeTheme(colorScheme, density, { motion, colour }),
    [colorScheme, density, motion, colour],
  );
  // The drawer copy of the cloud rail sits on the drawer's own (page) surface, as it always has.
  const onPage = inDrawer === true && colour === 'cloud';
  const body = <RailBody {...props} colour={colour} onPage={onPage} />;
  return onPage ? body : <ConfigProvider theme={chromeTheme}>{body}</ConfigProvider>;
}
