import type { ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StatusBar, View } from 'react-native';
import type { MessageKey, MessageValues } from '@loomtiq/i18n';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';
import { STATUS_STRIP_FONT_SIZE, floorFrameStyles } from './floor-frame-styles';
import { FloorHeader, type FloorLeading, type FloorTrailing } from './floor-header';

export type { FloorLeading, FloorTrailing };

export interface FloorAction {
  labelKey: MessageKey;
  onPress: () => void;
}

export interface FloorFrameProps {
  titleKey: MessageKey;
  titleValues?: MessageValues;
  subtitleKey?: MessageKey;
  subtitleValues?: MessageValues;
  /** The old one-sided status line; used when `placeText` is not given. */
  statusKey?: MessageKey;
  /** The place on the left of the status strip, already written out (unit, gate, shift). */
  placeText?: string;
  /** The connection on the right of the status strip. */
  connection?: 'online' | 'offline';
  leading?: FloorLeading;
  trailing?: FloorTrailing;
  /** Buttons in the bottom bar; with none, the bar is not drawn. */
  actions?: readonly FloorAction[];
  /** Drawn below the content, outside the scroll area. */
  dock?: ReactNode;
  children: ReactNode;
}

function ActionBar({
  actions,
  styles,
}: {
  actions: readonly FloorAction[];
  styles: ReturnType<typeof floorFrameStyles>;
}) {
  const { colours, density, t } = useMobileUi();
  if (actions.length === 0) return null;
  return (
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
  );
}

/**
 * The field app's page: a status strip (place on the left, connection on the right), a header
 * (leading button, title and subtitle, trailing button), scrolling content and a bottom dock.
 * Android draws under the system status bar, so the frame adds its height at the top. The
 * deprecated `SafeAreaView` is not used; `react-native-safe-area-context` is not installed.
 */
export function FloorFrame({
  titleKey,
  titleValues,
  subtitleKey,
  subtitleValues,
  statusKey,
  placeText,
  connection,
  leading,
  trailing,
  actions = [],
  dock,
  children,
}: FloorFrameProps) {
  const ui = useMobileUi();
  const { colours, t } = ui;
  const systemBarHeight = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) : 0;
  const styles = floorFrameStyles(ui, systemBarHeight);
  const stripText = {
    fontSize: STATUS_STRIP_FONT_SIZE,
    fontWeight: '800',
    color: colours.chromeText,
  } as const;
  const leftText = placeText ?? (statusKey === undefined ? undefined : t(statusKey));

  return (
    <View style={styles.root}>
      <View style={styles.page}>
        <View style={styles.statusStrip}>
          <KitText style={stripText}>{leftText}</KitText>
          {connection !== undefined && (
            <KitText style={stripText}>
              {t(connection === 'online' ? 'shell.connection.online' : 'shell.connection.offline')}
            </KitText>
          )}
        </View>
        <FloorHeader
          styles={styles}
          titleKey={titleKey}
          titleValues={titleValues}
          subtitleKey={subtitleKey}
          subtitleValues={subtitleValues}
          leading={leading}
          trailing={trailing}
        />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          {children}
        </ScrollView>
        {dock !== undefined && <View style={styles.dock}>{dock}</View>}
        <ActionBar actions={actions} styles={styles} />
      </View>
    </View>
  );
}
