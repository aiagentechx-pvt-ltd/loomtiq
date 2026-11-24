import { ConfigProvider, Flex, Menu, theme, Typography } from 'antd';
import { useMessages, useUiKit } from '../../../provider/use-ui';
import { shellMetrics } from '../../../theme/shell-metrics';
import { shellRegionThemes } from '../../../theme/themes';
import type { NavPartProps } from './types';

/** Above the screen list and the page: the module's name, then its sections as tabs. */
export function StripBar({ nav, onPick }: NavPartProps) {
  const t = useMessages();
  const { token } = theme.useToken();
  const { colorScheme } = useUiKit();
  if (nav.sections.length === 0) {
    return null;
  }
  return (
    <Flex
      component="nav"
      aria-label={t('shell.nav.sections')}
      className="lq-frame-module-bar"
      align="center"
      gap={token.sizeLG - shellMetrics.moduleTabPadding}
      style={{
        flex: 'none',
        padding: `0 ${token.sizeLG}px`,
        background: token.colorBgContainer,
        borderBottom: `${token.lineWidth}px solid ${token.colorBorderSecondary}`,
      }}
    >
      {nav.module ? <Typography.Text strong>{t(nav.module.labelKey)}</Typography.Text> : null}
      <ConfigProvider theme={shellRegionThemes(colorScheme).moduleBar}>
        <Menu
          mode="horizontal"
          selectedKeys={nav.selectedSection ? [nav.selectedSection] : []}
          onClick={({ key }) => onPick(nav.sections.find((s) => s.key === key)?.links[0]?.key)}
          items={nav.sections.map((section) => ({
            key: section.key,
            label: t(section.labelKey),
          }))}
          style={{ flex: 1, minWidth: 0, borderBottom: 0 }}
        />
      </ConfigProvider>
    </Flex>
  );
}
