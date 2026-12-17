import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';
import { pinPadStyles } from './pin-pad-styles';

const KEY_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  [null, '0', 'delete'],
] as const;
const DELETE_GLYPH = '⌫';
const DELETE_LABEL_KEY: MessageKey = 'floor.pin.delete';

export interface PinPadProps {
  /** How many digits make a PIN. */
  length: number;
  /** Receives the PIN once, when its last digit is pressed. */
  onComplete: (pin: string) => void;
  /** While true, presses do nothing, as when the sign-in call is out. */
  disabled?: boolean;
  /** A message shown above the keys; the entry clears when one arrives. */
  errorKey?: MessageKey;
}

interface PinKeyProps {
  label: string;
  glyph: string;
  disabled: boolean;
  onPress: () => void;
}

function PinKey({ label, glyph, disabled, onPress }: PinKeyProps) {
  const styles = pinPadStyles(useMobileUi());
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.key, disabled && styles.keyDisabled]}
    >
      <KitText style={[styles.keyLabel, disabled && styles.keyLabelDisabled]}>{glyph}</KitText>
    </Pressable>
  );
}

interface PinPadKeyProps {
  name: (typeof KEY_ROWS)[number][number];
  disabled: boolean;
  onDigit: (digit: string) => void;
  onDelete: () => void;
}

/** One cell of the key grid: a digit key, the delete key, or the empty cell left of zero. */
function PinPadKey({ name, disabled, onDigit, onDelete }: PinPadKeyProps) {
  const ui = useMobileUi();
  const { t } = ui;
  if (name === null) {
    return <View style={pinPadStyles(ui).keyGap} />;
  }
  if (name === 'delete') {
    return (
      <PinKey
        label={t(DELETE_LABEL_KEY)}
        glyph={DELETE_GLYPH}
        disabled={disabled}
        onPress={onDelete}
      />
    );
  }
  return <PinKey label={name} glyph={name} disabled={disabled} onPress={() => onDigit(name)} />;
}

/**
 * A PIN pad for gloved hands: ten digit keys and a delete key, each at least 56px high. The
 * screen shows a dot per digit and never the digits. After a full PIN, the next digit starts a
 * new entry, so a second wrong PIN can be retyped without the parent resetting the pad.
 */
export function PinPad({ length, onComplete, disabled = false, errorKey }: PinPadProps) {
  const ui = useMobileUi();
  const styles = pinPadStyles(ui);
  const [digits, setDigits] = useState('');

  useEffect(() => {
    if (errorKey !== undefined) {
      setDigits('');
    }
  }, [errorKey]);

  const deleteDigit = () => setDigits(digits.slice(0, -1));

  const pressDigit = (digit: string) => {
    const entered = digits.length >= length ? digit : digits + digit;
    setDigits(entered);
    if (entered.length === length) {
      onComplete(entered);
    }
  };

  return (
    <View style={styles.pad}>
      <View style={styles.dots}>
        {Array.from({ length }, (_, position) => (
          <View
            key={position}
            testID={position < digits.length ? 'pin-dot-filled' : 'pin-dot-empty'}
            style={[styles.dot, position < digits.length && styles.dotFilled]}
          />
        ))}
      </View>
      {errorKey !== undefined && (
        <KitText accessibilityRole="alert" style={styles.error}>
          {ui.t(errorKey)}
        </KitText>
      )}
      {KEY_ROWS.map((row) => (
        <View key={row.join()} style={styles.keyRow}>
          {row.map((key) => (
            <PinPadKey
              key={key ?? 'gap'}
              name={key}
              disabled={disabled}
              onDigit={pressDigit}
              onDelete={deleteDigit}
            />
          ))}
        </View>
      ))}
    </View>
  );
}
