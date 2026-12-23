import type { MessageKey } from '@loomtiq/i18n';
import { FieldButton, FieldCard, MessageText } from '@loomtiq/mobile-ui';
import type { FloorDeviceState } from '../enrolment/use-floor-device';

export interface EnrolmentNoticeProps {
  enrolment: FloorDeviceState;
  onEnrol: () => void;
  onReadAgain: () => void;
}

const LOST_ENROLMENT: Record<'refused' | 'storeFailed', MessageKey> = {
  refused: 'floor.device.noLongerEnrolled',
  storeFailed: 'floor.device.storeFailed',
};

/** What the launcher says about this device's enrolment, and the one thing to do about it. */
export function EnrolmentNotice({ enrolment, onEnrol, onReadAgain }: EnrolmentNoticeProps) {
  if (enrolment.name === 'notEnrolled') {
    return (
      <>
        {enrolment.reason !== 'neverEnrolled' && (
          <FieldCard tone="warning">
            <MessageText messageKey={LOST_ENROLMENT[enrolment.reason]} />
          </FieldCard>
        )}
        <FieldButton labelKey="floor.device.enrol" onPress={onEnrol} />
      </>
    );
  }
  if (enrolment.name === 'notRead') {
    return (
      <FieldCard tone="warning">
        <MessageText messageKey="floor.device.notRead" />
        <FieldButton labelKey="floor.device.tryAgain" onPress={onReadAgain} />
      </FieldCard>
    );
  }
  return null;
}
