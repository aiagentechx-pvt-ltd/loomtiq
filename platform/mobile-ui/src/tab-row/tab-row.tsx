import { Pressable, View } from 'react-native';
import type { MessageKey, MessageValues } from '@loomtiq/i18n';
import { KitText } from '../kit-text/kit-text';
import { useMobileUi } from '../provider/mobile-ui-provider';

const TAB_GAP = 8;
const TAB_RADIUS = 12;
const TAB_BORDER = 1.5;
const TAB_PADDING = 4;
const TAB_FONT_SIZE = 13;

export interface TabRowTab<TabKey extends string> {
  key: TabKey;
  labelKey: MessageKey;
  /** Values for the placeholders in the label, such as the count of the tab. */
  labelValues?: MessageValues;
}

export interface TabRowProps<TabKey extends string> {
  tabs: readonly TabRowTab<TabKey>[];
  selectedKey: TabKey;
  onSelect: (key: TabKey) => void;
}

/** The mockups' row of equal-width tabs over a list; one is always chosen, drawn filled. */
export function TabRow<TabKey extends string>({
  tabs,
  selectedKey,
  onSelect,
}: TabRowProps<TabKey>) {
  const { colours, density, t } = useMobileUi();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: TAB_GAP }}>
      {tabs.map(({ key, labelKey, labelValues }) => {
        const selected = key === selectedKey;
        return (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onSelect(key)}
            style={{
              flex: 1,
              minHeight: density.controlHeight,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: TAB_PADDING,
              borderRadius: TAB_RADIUS,
              borderWidth: TAB_BORDER,
              borderColor: selected ? colours.primary : colours.controlBorder,
              backgroundColor: selected ? colours.primary : colours.surface,
            }}
          >
            <KitText
              style={{
                textAlign: 'center',
                fontSize: TAB_FONT_SIZE,
                fontWeight: '900',
                color: selected ? colours.chromeTextActive : colours.text,
              }}
            >
              {t(labelKey, labelValues)}
            </KitText>
          </Pressable>
        );
      })}
    </View>
  );
}
