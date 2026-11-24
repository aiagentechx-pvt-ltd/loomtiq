import { Button } from 'antd';
import { useMessages } from '../../../provider/use-ui';
import { IconMenu } from '../../icons';
import type { NavPartProps } from './types';

/** The header button that opens the navigation drawer: on narrow screens, with the rail hidden, or on demand. */
export function MenuButton({ menu }: NavPartProps) {
  const t = useMessages();
  return (
    <Button
      ref={menu?.opener}
      type="text"
      aria-label={t('shell.nav.open')}
      aria-expanded={menu?.open ?? false}
      icon={<IconMenu />}
      onClick={menu?.onOpen}
    />
  );
}
