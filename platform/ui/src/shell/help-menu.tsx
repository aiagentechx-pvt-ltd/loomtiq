import { Badge, Flex, theme } from 'antd';
import { useRef, useState } from 'react';

export interface HelpdeskMenuItem {
  key: string;
  label: string;
  /** A number shown after the label, such as open tickets. Left out while unknown. */
  count?: number;
  /** What the count means, for a screen reader: "3 open". */
  countLabel?: string;
}

/** The helpdesk entries, shared by the status bar's Helpdesk button and the side menu's Help. */
export interface HelpMenu {
  items: readonly HelpdeskMenuItem[];
  /** `opener` is where focus belongs once whatever the entry opened closes. */
  onChoose: (key: string, opener: HTMLElement | null) => void;
  onOpenChange?: (open: boolean) => void;
}

function HelpdeskItemLabel({ item }: { item: HelpdeskMenuItem }) {
  const { token } = theme.useToken();
  return (
    <Flex align="center" justify="space-between" gap={token.sizeSM}>
      <span>{item.label}</span>
      {item.count === undefined ? null : (
        <>
          <Badge
            aria-hidden="true"
            count={item.count}
            showZero
            color={token.colorFillSecondary}
            style={{ color: token.colorText }}
          />
          {item.countLabel ? <span className="lq-frame-sr">{item.countLabel}</span> : null}
        </>
      )}
    </Flex>
  );
}

export function helpdeskMenuItems(items: readonly HelpdeskMenuItem[]) {
  return items.map((item) => ({ key: item.key, label: <HelpdeskItemLabel item={item} /> }));
}

/** The open state of a button with a helpdesk menu. A choice closes it and names its button as the opener. */
export function useHelpMenu({ onChoose, onOpenChange }: Omit<HelpMenu, 'items'>) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const changeOpen = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };
  const choose = (key: string) => {
    changeOpen(false);
    onChoose(key, button.current);
  };
  return { open, changeOpen, button, choose };
}
