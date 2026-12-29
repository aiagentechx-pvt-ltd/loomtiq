import type { ReactNode } from 'react';
import { ActionBar, Button, DisabledReason } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/**
 * The card's footer: Assign dock and Gate in. Reject vehicle, which the mockup draws here, is on the
 * Hold vehicle card.
 */
export function GateInFooter(props: {
  busy: boolean;
  /** Why Gate in waits, such as photos still uploading; none when it may be pressed. */
  waitReason?: string;
  /** Assign dock; none for a person who may not view the doors. */
  dockSelect?: ReactNode;
  onGateIn: () => void;
}) {
  const t = useMessages();
  return (
    <ActionBar start={null}>
      {props.dockSelect}
      {props.waitReason ? (
        <DisabledReason primary reason={props.waitReason}>
          {t('gate.in.submit')}
        </DisabledReason>
      ) : (
        <Button primary disabled={props.busy} onClick={props.onGateIn}>
          {t('gate.in.submit')}
        </Button>
      )}
    </ActionBar>
  );
}
