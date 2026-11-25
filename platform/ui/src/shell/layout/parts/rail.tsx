import { useMessages, useUiKit } from '../../../provider/use-ui';
import { chromeVars } from '../../../theme/extra';
import { chromeSet } from '../../../theme/palette';
import { shellMetrics } from '../../../theme/shell-metrics';
import { buildChromeTheme } from '../../../theme/themes';

  onPage: boolean;
}): CSSProperties {
  return {
  };
}

/** The module switcher: one button per module, labelled or icons only. */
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
    >
      <Flex
        component="ul"
        vertical
        gap={token.sizeXXS}
        style={{ flex: 1, margin: 0, padding: 0, listStyle: 'none' }}
      >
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
