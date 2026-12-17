import type { Preview } from '@storybook/react-vite';
import { UiKitProvider } from '../src/provider/ui-provider';

interface UiKitParameters {
  timeZone?: string;
  colorScheme?: 'light' | 'dark' | 'system';
  density?: 'compact' | 'comfortable' | 'spacious' | 'floor';
}

const preview: Preview = {
  parameters: {
    layout: 'fullscreen',
  },
  globalTypes: {
    colorScheme: {
      description: 'Colour scheme',
      toolbar: {
        title: 'Colour scheme',
        icon: 'circlehollow',
        items: [
          { value: 'light', title: 'Light' },
          { value: 'dark', title: 'Dark' },
        ],
        dynamicTitle: true,
      },
    },
    density: {
      description: 'Density',
      toolbar: {
        title: 'Density',
        icon: 'component',
        items: [
          { value: 'compact', title: 'Compact' },
          { value: 'comfortable', title: 'Comfortable' },
          { value: 'spacious', title: 'Spacious' },
          { value: 'floor', title: 'Floor' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: {
    colorScheme: 'light',
    density: 'compact',
  },
  decorators: [
    (Story, context) => {
      const uiKit = (context.parameters.uiKit ?? {}) as UiKitParameters;
      const timeZone = uiKit.timeZone ?? 'Asia/Kolkata';
      const colorScheme =
        uiKit.colorScheme ?? (context.globals.colorScheme === 'dark' ? 'dark' : 'light');
      const density =
        uiKit.density ??
        (context.globals.density === 'comfortable' ||
        context.globals.density === 'spacious' ||
        context.globals.density === 'floor'
          ? context.globals.density
          : 'compact');
      return (
        <UiKitProvider timeZone={timeZone} colorScheme={colorScheme} density={density}>
          <Story />
        </UiKitProvider>
      );
    },
  ],
};

export default preview;
