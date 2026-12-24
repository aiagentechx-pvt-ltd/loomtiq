import { InlineAlert } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { DeliveryCommands } from './use-delivery-commands';

/** Why the last action did not go through, and a way to send it again when its result is not known. */
export function DeliveryProblem({
  commands: { problemText, sendAgain },
}: {
  commands: DeliveryCommands;
}) {
  const t = useMessages();
  if (problemText === null) {
    return null;
  }
  const action = sendAgain
    ? { label: t('form.held.sendAgain'), onClick: sendAgain, button: true }
    : undefined;
  return <InlineAlert tone="error" title={problemText} action={action} />;
}
