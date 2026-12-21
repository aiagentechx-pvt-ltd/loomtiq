import type { ElementRef, Ref } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';
import { BarcodeGlyph } from './scan-dock-glyphs';
import type { scanDockStyles } from './scan-dock-styles';

const SUBMIT_GLYPH = '→';
const FIELD_GLYPH_SIZE = 22;

interface ScanDockFieldProps {
  styles: ReturnType<typeof scanDockStyles>;
  inputRef: Ref<ElementRef<typeof TextInput>>;
  text: string;
  onChangeText: (text: string) => void;
  /** Enter on the field and the submit button both call this. */
  onSubmit: () => void;
  placeholderKey: MessageKey;
  /** True only in Type mode: the scanner types the code, so the keyboard stays down. */
  keyboardShown: boolean;
}

/** The 56px field that keeps focus, with its submit button. */
export function ScanDockField({
  styles,
  inputRef,
  text,
  onChangeText,
  onSubmit,
  placeholderKey,
  keyboardShown,
}: ScanDockFieldProps) {
  const { t, fontFamily, colours } = useMobileUi();
  return (
    <View style={styles.inputRow}>
      <BarcodeGlyph size={FIELD_GLYPH_SIZE} color={colours.primary} />
      <TextInput
        ref={inputRef}
        value={text}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        placeholder={t(placeholderKey)}
        autoFocus
        submitBehavior="submit"
        showSoftInputOnFocus={keyboardShown}
        autoCorrect={false}
        autoCapitalize="none"
        accessibilityLabel={t('floor.dock.label')}
        style={[styles.field, { fontFamily: fontFamily('800') }]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('floor.dock.submit')}
        onPress={onSubmit}
        style={styles.submit}
      >
        <KitText style={styles.submitLabel}>{SUBMIT_GLYPH}</KitText>
      </Pressable>
    </View>
  );
}
