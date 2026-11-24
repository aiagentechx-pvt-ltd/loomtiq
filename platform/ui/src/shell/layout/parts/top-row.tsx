import { ConfigProvider, Menu } from 'antd';
import { useMessages, useUiKit } from '../../../provider/use-ui';
import { chromeSet } from '../../../theme/palette';
import { shellMetrics } from '../../../theme/shell-metrics';
import { moduleScreens } from '../nav-model';
import type { NavPartProps } from './types';

/** About 440px at 1440 wide, none by 1000px, so the search keeps its room on smaller screens. */
const rowMinWidth = 'clamp(0px, 100vw - 1000px, 480px)';

const rowTheme = {
  components: { Menu: { horizontalLineHeight: `${shellMetrics.headerHeight - 2}px` } },
};

/** The modules as a row in the header. With a floating layer, a module opens it instead of its first screen. */
export function TopRow({ nav, onPick, colour, fly }: NavPartProps) {
  const t = useMessages();
  const { colorScheme } = useUiKit();
  const current = nav.module?.key;
  return (
    // The row gets room before the header search does on a wide screen; the rest fold into "…".
    <nav aria-label={t('shell.nav.label')} style={{ flex: '1 1 0', minWidth: rowMinWidth }}>
      <ConfigProvider theme={rowTheme}>
        <Menu
          mode="horizontal"
          theme={chromeSet(colour, colorScheme).onDark ? 'dark' : 'light'}
          triggerSubMenuAction="click"
          selectedKeys={current ? [current] : []}
          getPopupContainer={(node) => node.parentElement ?? document.body}
          onClick={({ key, domEvent }) => {
            const module = nav.modules.find((entry) => entry.key === key);
            if (!module) {
              return;
            }
            if (fly) {
              fly.toggle(module.key, domEvent.currentTarget as HTMLElement);
            } else {
              onPick(moduleScreens(module)[0]?.key);
            }
          }}
          items={nav.modules.map((module) => ({
            key: module.key,
            label: t(module.labelKey),
            'aria-current': module.key === current ? ('true' as const) : undefined,
            ...(fly
              ? { 'aria-haspopup': 'true' as const, 'aria-expanded': fly.module === module.key }
              : {}),
          }))}
          style={{ minWidth: 0, borderBottom: 0, background: 'transparent' }}
        />
      </ConfigProvider>
    </nav>
  );
}
