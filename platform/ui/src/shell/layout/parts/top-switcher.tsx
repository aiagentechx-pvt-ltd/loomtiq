import { Button, Dropdown, theme } from 'antd';
import { useMessages } from '../../../provider/use-ui';
import { IconChevronDown, moduleIcons } from '../../glyphs';
import { Monogram } from '../monogram';
import { moduleScreens } from '../nav-model';
import type { NavPartProps } from './types';

/** One header button naming the current module, with a menu of every module. */
export function TopSwitcher({ nav, onPick }: NavPartProps) {
  const t = useMessages();
  const { token } = theme.useToken();
  const current = nav.module;
  if (!current) {
    return null;
  }
  const label = t(current.labelKey);
  const Icon = current.iconKey ? moduleIcons[current.iconKey] : undefined;
  return (
    <nav aria-label={t('shell.nav.label')} style={{ flex: 'none' }}>
      <Dropdown
        trigger={['click']}
        autoFocus
        getPopupContainer={(node) => node.parentElement ?? document.body}
        menu={{
          selectable: true,
          selectedKeys: [current.key],
          onClick: ({ key }) =>
            onPick(moduleScreens(nav.modules.find((module) => module.key === key) ?? current)[0]?.key),
          items: nav.modules.map((module) => {
            const name = t(module.labelKey);
            const ModuleIcon = module.iconKey ? moduleIcons[module.iconKey] : undefined;
            return {
              key: module.key,
              label: name,
              // A wrapper takes antd's icon class and gap, which the line glyphs do not accept.
              icon: (
                <span aria-hidden="true" style={{ display: 'inline-flex' }}>
                  {ModuleIcon ? <ModuleIcon /> : <Monogram text={name} />}
                </span>
              ),
              'aria-current': module.key === current.key ? ('true' as const) : undefined,
            };
          }),
        }}
      >
        <Button
          type="text"
          aria-label={t('shell.nav.module', { name: label })}
          aria-haspopup="menu"
          icon={Icon ? <Icon /> : <Monogram text={label} />}
          style={{ fontWeight: token.fontWeightStrong }}
        >
          {label}
          <IconChevronDown />
        </Button>
      </Dropdown>
    </nav>
  );
}
