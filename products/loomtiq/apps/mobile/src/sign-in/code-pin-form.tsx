import { useState } from 'react';
import type { FloorPerson, Reachability } from '@loomtiq/mobile-kit';
import {
  FieldButton,
  FloorFrame,
  TextField,
  useMobileUi,
  type TextFieldError,
} from '@loomtiq/mobile-ui';
import { useBackPress } from '../navigation/use-back-press';
import { EMPLOYEE_CODE_LIMIT, readBadge } from './badge-code';
import { useUnattendedStep } from './use-unattended-step';

export interface CodePinFormProps {
  unitCode: string;
  /** After this time with no progress the step is left. */
  idleMinutes: number;
  connection: Reachability;
  /** `shownName` is the employee ID as typed; left out when the field held an issued badge, which is a secret. */
  onPerson: (person: FloorPerson, shownName?: string) => void;
  onBack: () => void;
}

/** The employee ID typed by hand, for a person without a badge. The PIN step comes after it. */
export function CodePinForm(props: CodePinFormProps) {
  const { unitCode, idleMinutes, connection, onPerson, onBack } = props;
  const { t } = useMobileUi();
  const [typedText, setTypedText] = useState('');
  const [error, setError] = useState<TextFieldError>();
  useBackPress(onBack);
  useUnattendedStep({ idleMinutes, progress: typedText, onLeave: onBack });

  const continueToPin = () => {
    // The form opens only where the policy takes employee codes, so none is refused here.
    const reading = readBadge(typedText.trim(), { codePinAllowed: true });
    if (reading.kind !== 'person') {
      setError({ messageKey: 'floor.codePin.invalid' });
      return;
    }
    const { person } = reading;
    onPerson(person, 'employeeCode' in person ? person.employeeCode : undefined);
  };

  return (
    <FloorFrame
      titleKey="floor.signIn.pinAction"
      placeText={t('floor.status.unit', { unit: unitCode })}
      connection={connection}
      leading={{ kind: 'back', onPress: onBack }}
    >
      <TextField
        labelKey="floor.codePin.label"
        text={typedText}
        onChangeText={setTypedText}
        limit={EMPLOYEE_CODE_LIMIT}
        error={error}
      />
      <FieldButton labelKey="floor.codePin.continue" tone="primary" onPress={continueToPin} />
    </FloorFrame>
  );
}
