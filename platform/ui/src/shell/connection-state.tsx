import { Flex, Tag, theme } from 'antd';
import { StatusChip } from '../components/controls';
import { useMessages } from '../provider/use-ui';
import { shellMetrics } from '../theme/shell-metrics';

export interface ShellConnectionState {
  online: boolean;
  queued: number;
}

/** Header chip for queued changes and offline state; the host supplies `online` and `queued`. */
export function ConnectionStatusChip({ online, queued }: ShellConnectionState) {
  const t = useMessages();
  if (online) {
    if (queued <= 0) {
      return null;
    }
    return (
      <StatusChip tone="info" dot="blue">
        {t('shell.connection.sending', { count: queued })}
      </StatusChip>
    );
  }
  return (
    <span role="status">
      <StatusChip tone="warning" dot="amber">
        {t('shell.connection.offlineChip', { count: queued })}
      </StatusChip>
    </span>
  );
}

/** Shown under the header while offline; polite status, not an alert. */
export function OfflineConnectionBanner({ queued }: { queued: number }) {
  const t = useMessages();
  const { token } = theme.useToken();
  return (
    <div
      className="lq-connection-banner"
      role="status"
      aria-live="polite"
      style={{
        marginBottom: token.sizeMD,
        padding: `${token.sizeSM}px ${token.sizeMD}px`,
        background: token.colorWarningBg,
        border: `${token.lineWidth * 2}px solid ${token.colorWarningText}`,
        borderRadius: token.borderRadius,
        color: token.colorText,
      }}
    >
      <Flex align="center" gap={token.sizeSM} wrap="wrap">
        <Flex
          vertical
          gap={shellMetrics.connectionBannerLineGap}
          style={{ flex: `1 1 ${shellMetrics.connectionBannerTextMinWidth}px` }}
        >
          <strong>{t('shell.connection.offlineBanner.title')}</strong>
          <span style={{ fontSize: token.fontSizeSM, color: token.colorTextSecondary }}>
            {t('shell.connection.offlineBanner.body')}
          </span>
        </Flex>
        {queued > 0 ? (
          <Tag style={{ margin: 0, fontWeight: token.fontWeightStrong }}>
            {t('shell.connection.offlineBanner.waiting', { count: queued })}
          </Tag>
        ) : null}
      </Flex>
    </div>
  );
}
