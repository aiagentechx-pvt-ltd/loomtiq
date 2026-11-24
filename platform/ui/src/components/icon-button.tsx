import { Button } from 'antd';
import type { ReactNode, Ref } from 'react';
import type { MessageKey, MessageValues } from '../i18n/en';
import { useMessages } from '../provider/use-ui';

export interface IconButtonProps {
  labelKey: MessageKey;
  labelVars?: MessageValues;
  icon: ReactNode;
  onClick?: () => void;
  ref?: Ref<HTMLButtonElement>;
}

const iconButtonSize = 32;

export function IconButton({ labelKey, labelVars, icon, onClick, ref }: IconButtonProps) {
  const t = useMessages();
  return (
    <Button
      ref={ref}
      className="lq-icon-button"
      aria-label={t(labelKey, labelVars)}
      icon={icon}
      onClick={onClick}
      style={{ width: iconButtonSize, height: iconButtonSize, minWidth: iconButtonSize }}
    />
  );
}
