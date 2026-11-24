import { Alert } from 'antd';
import { forwardRef } from 'react';
import { useMessages } from '../provider/use-ui';

interface ChooseBranchNoticeProps {
  lost: { name: string } | null;
  failed: boolean;
  defaultNotSaved: string | null;
}

/** What went wrong with the last open, said first: a lost branch, a failed open, or an unsaved default. */
export const ChooseBranchNotice = forwardRef<HTMLDivElement, ChooseBranchNoticeProps>(
  function ChooseBranchNotice({ lost, failed, defaultNotSaved }, ref) {
    const t = useMessages();
    if (lost) {
      return (
        <div ref={ref} tabIndex={-1}>
          <Alert
            type="info"
            showIcon
            role="alert"
            title={t('shell.chooseBranch.lost.title', { name: lost.name })}
            description={t('shell.chooseBranch.lost.description')}
          />
        </div>
      );
    }
    if (failed) {
      return (
        <div ref={ref} tabIndex={-1}>
          <Alert type="error" showIcon role="alert" title={t('shell.chooseBranch.failed')} />
        </div>
      );
    }
    return defaultNotSaved ? (
      <div ref={ref} tabIndex={-1}>
        <Alert type="warning" showIcon role="alert" title={defaultNotSaved} />
      </div>
    ) : null;
  },
);
