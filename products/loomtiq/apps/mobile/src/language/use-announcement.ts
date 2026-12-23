import { useEffect } from 'react';
import { AccessibilityInfo } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { useMobileUi } from '@loomtiq/mobile-ui';

/** Speaks a message that appears away from the field: a screen reader stays on the field. */
export function useAnnouncement(messageKey: MessageKey | undefined): void {
  const { t } = useMobileUi();
  useEffect(() => {
    if (messageKey !== undefined) {
      AccessibilityInfo.announceForAccessibility(t(messageKey));
    }
  }, [messageKey, t]);
}
