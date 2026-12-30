import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import StandardsPage from './standards-page';

type AssignmentLevel = NonNullable<MenuResponse['assignment']>['level'];

const session = vi.hoisted(() => ({ menu: {} }));
const numbers = vi.hoisted(() => ({ read: vi.fn() }));

vi.mock('../../session/session', () => ({ useSession: () => session }));

vi.mock('@loomtiq/quality/ui', async () => {
  const actual = await vi.importActual<typeof import('@loomtiq/quality/ui')>('@loomtiq/quality/ui');
  return {
    ...actual,
    httpInspectionApi: () => ({ setup: () => Promise.resolve(actual.sampledStandardsSample) }),
    httpSamplingNumbersApi: () => {
      const api = new actual.MemorySamplingNumbersApi(actual.samplingNumbersSample);
      numbers.read.mockImplementation(api.read);
      return Object.assign(api, { read: numbers.read });
    },
  };
});

afterEach(() => {
  cleanup();
  numbers.read.mockReset();
});

const OWN_PERCENTAGE = '15 · Set for your company (standard value 10)';

/** Opens the page for a person who may view inspections and has these rights on sampling plans. */
async function openPage(samplingRights: string[], level: AssignmentLevel = 'corporate') {
  const menus = [
    { module: 'quality', menu: 'inspection', actions: ['view'] },
    ...(samplingRights.length === 0
      ? []
      : [{ module: 'quality', menu: 'sampling-plan', actions: samplingRights }]),
  ];
  session.menu = { menus, assignment: { level } };
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter>
        <StandardsPage />
      </MemoryRouter>
    </UiKitProvider>,
  );
  await screen.findByRole('heading', { name: 'Standard A' });
}

describe('sampling numbers on the standards page', () => {
  it('#2082 TC1 offers the form to a person who may change the sampling plans', async () => {
    await openPage(['view', 'edit']);

    expect(await screen.findByText(OWN_PERCENTAGE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save numbers' })).toBeInTheDocument();
  });

  it('#2082 TC1 shows the numbers without the form to a person who may only view them', async () => {
    await openPage(['view']);

    expect(await screen.findByText(OWN_PERCENTAGE)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save numbers' })).not.toBeInTheDocument();
    expect(screen.getByText('You may read these numbers, not change them.')).toBeInTheDocument();
  });

  it('#2082 TC3 opens as before for a person with no right on the sampling plans', async () => {
    await openPage([]);

    expect(screen.getAllByRole('button', { name: /^Standard [ABC]$/ })).toHaveLength(3);
    expect(screen.queryByText('Units to inspect')).not.toBeInTheDocument();
    expect(numbers.read).not.toHaveBeenCalled();
  });

  it.each<AssignmentLevel>(['company', 'branch'])(
    '#2082 TC1 asks for no numbers for a %s user, whom the server refuses them',
    async (level) => {
      await openPage(['view', 'edit'], level);

      expect(screen.queryByText('Units to inspect')).not.toBeInTheDocument();
      expect(numbers.read).not.toHaveBeenCalled();
    },
  );
});
