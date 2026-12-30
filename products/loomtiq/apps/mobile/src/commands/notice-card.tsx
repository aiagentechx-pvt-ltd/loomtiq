import { useEffect } from 'react';
import { AccessibilityInfo } from 'react-native';
import { DataText, FieldCard, MessageText, useMobileUi } from '@loomtiq/mobile-ui';
import type { Notice } from './send-failure';

/** What a scan or a send told the worker: the screen's words, or the server's own refusal. */
export function NoticeCard({ notice }: { notice: Notice }) {
  const { t } = useMobileUi();
  const spoken = notice.kind === 'words' ? t(notice.key, notice.values) : notice.message;
  // Read out once for each notice: a screen reader is still at the button that was pressed.
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(spoken);
  }, [notice, spoken]);
  return (
    <FieldCard tone="error">
      {notice.kind === 'words' ? (
        <MessageText messageKey={notice.key} values={notice.values} />
      ) : (
        <DataText text={notice.message} />
      )}
    </FieldCard>
  );
}
