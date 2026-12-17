import type { ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StatusBar, View } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';
import { STATUS_STRIP_FONT_SIZE, floorFrameStyles } from './floor-frame-styles';

export interface FloorAction {
  labelKey: MessageKey;
  onPress: () => void;
}

export interface FloorFrameProps {
  titleKey: MessageKey;
  statusKey: MessageKey;
  /** Buttons in the bottom bar; with none, the bar is not drawn. */
  actions?: readonly FloorAction[];
  children: ReactNode;
}

/**
 * The field app's page: a status strip, an app bar, scrolling content and a bottom action bar.
 * Android draws under the system status bar, so the frame adds its height at the top. The
 * deprecated `SafeAreaView` is not used; `react-native-safe-area-context` is not installed.
 */
export function FloorFrame({ titleKey, statusKey, actions = [], children }: FloorFrameProps) {
  const ui = useMobileUi();
  const { colours, density, t } = ui;
  const systemBarHeight = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) : 0;
  const styles = floorFrameStyles(ui, systemBarHeight);

  return (
    <View style={styles.root}>
      <View style={styles.page}>
        <View style={styles.statusStrip}>
          <KitText style={{ fontSize: STATUS_STRIP_FONT_SIZE, color: colours.chromeText }}>
            {t(statusKey)}
          </KitText>
        </View>
        <View style={styles.appBar}>
          <KitText
            accessibilityRole="header"
            style={{ fontSize: density.fontSize, color: colours.chromeTextActive }}
          >
            {t(titleKey)}
          </KitText>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          {children}
        </ScrollView>
        {actions.length > 0 && (
          <View style={styles.actionBar}>
            {actions.map((action) => (
              <Pressable
                key={action.labelKey}
                accessibilityRole="button"
                onPress={action.onPress}
                style={styles.action}
              >
                <KitText style={{ fontSize: density.fontSize, color: colours.chromeTextActive }}>
                  {t(action.labelKey)}
                </KitText>
              </Pressable>
            ))}
          </View>
        )}
      </View>
    </View>
  );
}
