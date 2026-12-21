import { DataText, FieldCard, MessageText } from '@loomtiq/mobile-ui';
import type { Notice } from './send-failure';

/** What a scan or a send told the worker: the screen's words, or the server's own refusal. */
export function NoticeCard({ notice }: { notice: Notice }) {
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
