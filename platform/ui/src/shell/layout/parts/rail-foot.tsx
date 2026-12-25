import { Button, Dropdown, Flex, theme, Tooltip, type ButtonProps, type MenuProps } from 'antd';
import type { ReactNode } from 'react';
import { useMessages } from '../../../provider/use-ui';
import { IconFloorView, IconRailHelp, IconTheme } from '../../glyphs-kit';
import { helpdeskMenuItems, useHelpMenu, type HelpMenu } from '../../help-menu';
import { RailItemLabel, railItemStyle } from './rail-g';
import type { NavPartProps, RailFootActions } from './types';

/** The Help entry that is the kit's own. The host's entries use keys of their own. */
const SHORTCUTS_KEY = 'shell-shortcuts';

interface RailLook {
  rail: NavPartProps['rail'];
  side: NavPartProps['side'];
  onPage: boolean;
  itemMinHeight: number;
}

/** The names stand in a tooltip on the icons rail, as for the modules. */
function FootItem({
  look,
  label,
  children,
}: {
  look: RailLook;
  label: string;
  children: ReactNode;
}) {
  return look.rail === 'icons' ? (
    <Tooltip title={label} placement={look.side === 'start' ? 'right' : 'left'}>
      <span>{children}</span>
    </Tooltip>
  ) : (
    children
  );
}

function useFootButtonProps(look: RailLook, label: string): ButtonProps {
  const { token } = theme.useToken();
  const { itemMinHeight, onPage } = look;
  return {
    type: 'text',
    block: true,
    'aria-label': label,
    style: railItemStyle({ token, itemMinHeight, onPage, current: false }),
    children: look.rail === 'labels' ? <RailItemLabel label={label} /> : null,
  };
}

function FootButton({
  look,
  label,
  icon,
  pressed,
  onClick,
}: {
  look: RailLook;
  label: string;
  icon: ReactNode;
  /** Given for a button that turns something on and off. */
  pressed?: boolean;
  onClick: () => void;
}) {
  const buttonProps = useFootButtonProps(look, label);
  return (
    <FootItem look={look} label={label}>
      <Button {...buttonProps} icon={icon} aria-pressed={pressed} onClick={onClick} />
    </FootItem>
  );
}

function HelpMenuButton({
  look,
  help,
  onShortcuts,
}: {
  look: RailLook;
  help: HelpMenu;
  onShortcuts: () => void;
}) {
  const t = useMessages();
  const { open, changeOpen, button, choose } = useHelpMenu({
    onOpenChange: help.onOpenChange,
    onChoose: (key, opener) => {
      if (key !== SHORTCUTS_KEY) {
        help.onChoose(key, opener);
        return;
      }
      // The dialog gives focus back to what had it, and the menu entry is hidden by then.
      opener?.focus();
      onShortcuts();
    },
  });
  const label = t('shell.status.help');
  const buttonProps = useFootButtonProps(look, label);
  const menu: MenuProps = {
    'aria-label': label,
    items: [
      ...helpdeskMenuItems(help.items),
      { key: SHORTCUTS_KEY, label: t('shell.user.shortcuts') },
    ],
    onClick: ({ key }) => choose(key),
  };
  return (
    <FootItem look={look} label={label}>
      <Dropdown
        trigger={['click']}
        placement={look.side === 'start' ? 'topLeft' : 'topRight'}
        open={open}
        onOpenChange={changeOpen}
        menu={menu}
      >
        <Button
          {...buttonProps}
          ref={button}
          icon={<IconRailHelp />}
          aria-haspopup="menu"
          aria-expanded={open}
        />
      </Dropdown>
    </FootItem>
  );
}

/** The floor view, the theme and help: three buttons under the modules, in view on a long page. */
export function RailFoot({ foot, ...look }: RailLook & { foot: RailFootActions }) {
  const t = useMessages();
  const { token } = theme.useToken();
  return (
    <Flex vertical gap={token.sizeXXS}>
      <FootButton
        look={look}
        label={t('shell.view.floor')}
        icon={<IconFloorView />}
        pressed={foot.floorView}
        onClick={foot.onToggleFloorView}
      />
      <FootButton
        look={look}
        label={t('shell.view.dark')}
        icon={<IconTheme />}
        pressed={foot.dark}
        onClick={foot.onToggleTheme}
      />
      {foot.help ? (
        <HelpMenuButton look={look} help={foot.help} onShortcuts={foot.onShortcuts} />
      ) : (
        <FootButton
          look={look}
          label={t('shell.status.help')}
          icon={<IconRailHelp />}
          onClick={foot.onShortcuts}
        />
      )}
    </Flex>
  );
}
