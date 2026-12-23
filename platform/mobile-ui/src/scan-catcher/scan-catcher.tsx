import { useRef, useState, type ElementRef } from 'react';
import { StyleSheet, TextInput } from 'react-native';

/** One pixel: Android gives no focus to a view without a size. */
const UNSEEN_SIZE = 1;

const styles = StyleSheet.create({
  field: { position: 'absolute', width: UNSEEN_SIZE, height: UNSEEN_SIZE, opacity: 0, padding: 0 },
});

export interface ScanCatcherProps {
  /** Receives the trimmed code when the scanner ends it with Enter. */
  onScan: (code: string) => void;
}

/**
 * Takes a scanner's code (typed by its DataWedge profile, then Enter) on a screen that must not show
 * it, such as a badge that signs a person in. It is never drawn and is hidden from screen readers.
 * It holds the focus, so use it only where no other field is on the screen.
 */
export function ScanCatcher({ onScan }: ScanCatcherProps) {
  const field = useRef<ElementRef<typeof TextInput>>(null);
  const [text, setText] = useState('');
  return (
    <TextInput
      ref={field}
      testID="scan-catcher"
      value={text}
      onChangeText={setText}
      onSubmitEditing={({ nativeEvent }) => {
        // Read from the event: `text` can be a character behind a scanner that types fast.
        const code = nativeEvent.text.trim();
        // Not `clear()`: Android ignores it when the last key and Enter arrive together, and the
        // next scan would then be added to this one.
        setText('');
        if (code.length > 0) {
          onScan(code);
        }
      }}
      onBlur={() => field.current?.focus()}
      autoFocus
      submitBehavior="submit"
      showSoftInputOnFocus={false}
      caretHidden
      contextMenuHidden
      autoCorrect={false}
      autoCapitalize="none"
      autoComplete="off"
      importantForAutofill="no"
      // React Native drops `importantForAccessibility` on an Android text field and reads only this.
      aria-hidden
      style={styles.field}
    />
  );
}
