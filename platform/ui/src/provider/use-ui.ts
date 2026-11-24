import { useContext } from 'react';
import { translate, type MessageValues } from '../i18n/translate';
import type { MessageKey } from '../i18n/en';
import { formatBranchDate, formatBranchDateTime, formatBranchTime } from '../datetime/format';
import { UiKitContext } from './ui-context';

export function useUiKit() {
  return useContext(UiKitContext);
}

export function useMessages() {
  return (key: MessageKey, values?: MessageValues) => translate(key, values);
}

export function useBranchClock() {
  const { timeZone } = useUiKit();
  return {
    timeZone,
    formatDate: (input: string | Date) => formatBranchDate(input, timeZone),
    formatTime: (input: string | Date) => formatBranchTime(input, timeZone),
    formatDateTime: (input: string | Date) => formatBranchDateTime(input, timeZone),
  };
}
