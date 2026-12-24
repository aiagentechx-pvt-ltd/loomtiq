import { InlineAlert } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { CheckCommands } from './use-check-commands';

/** Why the last command did not go through, with the way on: send it again, or upload another file. */
export function CheckProblem({
  commands: { problemText, sendAgain, needsNewFile },
  onUpload,
}: {
  commands: CheckCommands;
  /** Left out in the upload dialog itself. */
  onUpload?: () => void;
}) {
  const t = useMessages();
  if (problemText === null) {
    return null;
  }
  const uploadAction =
    needsNewFile && onUpload
      ? { label: t('integration.stockFile.open'), onClick: onUpload, button: true }
      : undefined;
  const action = sendAgain
    ? { label: t('form.held.sendAgain'), onClick: sendAgain, button: true }
    : uploadAction;
  return <InlineAlert tone="error" title={problemText} action={action} />;
}
