import { useEffect, useRef, useState, type ElementRef } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { scanDockStyles } from './scan-dock-styles';

export interface ScanDockProps {
  /** Receives the trimmed code once, when Enter ends it. */
  onScan: (code: string) => void;
  /** The code the screen took last; shown under the field. */
  lastCode?: string;
}

/**
 * A field that keeps focus for a scanner whose DataWedge profile types the code and then Enter.
 * The soft keyboard stays down so it does not cover the screen; the keyboard button brings it up
 * for typing by hand.
 */
export function ScanDock({ onScan, lastCode }: ScanDockProps) {
  const ui = useMobileUi();
  const { t } = ui;
  const styles = scanDockStyles(ui);
  const inputRef = useRef<ElementRef<typeof TextInput>>(null);
  const [text, setText] = useState('');
  const [keyboardShown, setKeyboardShown] = useState(false);

  // The keyboard setting only applies on focus, so the field loses it and takes it again.
  useEffect(() => {
    inputRef.current?.blur();
    inputRef.current?.focus();
  }, [keyboardShown]);

  const sendOnSubmit = () => {
    const code = text.trim();
    if (code.length === 0) {
      return;
    }
    onScan(code);
    setText('');
    inputRef.current?.focus();
  };

  return (
    <View style={styles.dock}>
      <Text style={styles.label}>{t('scan.label')}</Text>
      <View style={styles.row}>
        <TextInput
          ref={inputRef}
          value={text}
          onChangeText={setText}
          onSubmitEditing={sendOnSubmit}
          autoFocus
          submitBehavior="submit"
          showSoftInputOnFocus={keyboardShown}
          autoCorrect={false}
          autoCapitalize="none"
          accessibilityLabel={t('scan.label')}
          style={styles.field}
        />
        <Pressable
          accessibilityRole="button"
          onPress={() => setKeyboardShown(true)}
          style={styles.keyboardButton}
        >
          <Text style={styles.keyboardLabel}>{t('scan.keyboard')}</Text>
        </Pressable>
      </View>
      <Text style={styles.hint}>{t('scan.hint')}</Text>
      {lastCode !== undefined && (
        <Text style={styles.label}>
          {t('scanResult.lastScans')}: {lastCode}
        </Text>
      )}
    </View>
  );
}
