import { fireEvent, render, screen } from '@testing-library/react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { TabRow } from './tab-row';

const tabs = [
  { key: 'received', labelKey: 'floor.step.done' },
  { key: 'waiting', labelKey: 'floor.home.queueWaiting', labelValues: { count: 3, minutes: 12 } },
] as const;

it('#1849 TC1 the tab row marks the chosen tab only, and words each tab with its values', async () => {
  await render(
    <MobileUiProvider>
      <TabRow tabs={tabs} selectedKey="waiting" onSelect={jest.fn()} />
    </MobileUiProvider>,
  );
  expect(screen.getAllByRole('tab')).toHaveLength(2);
  expect(screen.getByRole('tab', { name: /3.*12/, selected: true })).toBeTruthy();
  expect(screen.getByRole('tab', { selected: false })).toBeTruthy();
});

it('#1849 TC1 pressing a tab gives its key', async () => {
  const onSelect = jest.fn();
  await render(
    <MobileUiProvider>
      <TabRow tabs={tabs} selectedKey="waiting" onSelect={onSelect} />
    </MobileUiProvider>,
  );
  await fireEvent.press(screen.getByRole('tab', { selected: false }));
  expect(onSelect).toHaveBeenCalledWith('received');
});
