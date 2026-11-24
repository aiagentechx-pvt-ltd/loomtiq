import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../../provider/ui-provider';
import { ScreensBody, WorkingContextBody } from './cards';

afterEach(cleanup);

describe('WorkingContextBody', () => {
  it('lists each fact as a label and its value', () => {
    render(
      <UiKitProvider timeZone="Asia/Kolkata">
        <WorkingContextBody
          facts={[
            { labelKey: 'shell.home.company', value: 'Northwind Textiles' },
            { labelKey: 'shell.home.branch', value: 'Marina' },
          ]}
        />
      </UiKitProvider>,
    );
    expect(screen.getByText('Company')).toBeTruthy();
    expect(screen.getByText('Northwind Textiles')).toBeTruthy();
    expect(screen.getByText('Branch')).toBeTruthy();
    expect(screen.getByText('Marina')).toBeTruthy();
  });
});

describe('ScreensBody', () => {
  const navigation = [
    {
      key: 'master-data',
      labelKey: 'nav.masterData' as const,
      links: [{ key: 'branches', labelKey: 'nav.masterData.branches' as const }],
    },
  ];

  it('opens a screen from the list of granted screens', async () => {
    const onNavigate = vi.fn();
    render(
      <UiKitProvider timeZone="Asia/Kolkata">
        <ScreensBody navigation={navigation} onNavigate={onNavigate} />
      </UiKitProvider>,
    );
    expect(screen.getByText('Master data')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Branches' }));
    expect(onNavigate).toHaveBeenCalledWith('branches');
  });

  it('says so when no screens are granted', () => {
    render(
      <UiKitProvider timeZone="Asia/Kolkata">
        <ScreensBody navigation={[]} onNavigate={() => {}} />
      </UiKitProvider>,
    );
    expect(screen.getByText('No screens are assigned to you.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
