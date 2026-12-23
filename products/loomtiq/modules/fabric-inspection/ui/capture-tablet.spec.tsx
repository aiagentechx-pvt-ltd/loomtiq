import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordDefectSchema, type InspectionSetup } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { FourPointCaptureScreen } from './capture-screen';
import { sampleRequestId, sampleSetup, SampleCaptureApi } from './capture.sample';

afterEach(cleanup);

function renderTablet(api: SampleCaptureApi) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <FourPointCaptureScreen
        api={api}
        requestId={sampleRequestId}
        canCapture
        touch
        onFinished={vi.fn()}
      />
    </UiKitProvider>,
  );
}

async function pickTile(group: string, label: string) {
  const tiles = await screen.findByRole('radiogroup', { name: group });
  await userEvent.click(within(tiles).getByRole('radio', { name: label }));
}

async function openReadings() {
  await userEvent.click(await screen.findByRole('button', { name: /^Actual length/ }));
}

async function measureRoll() {
  await openReadings();
  for (const [field, value] of [
    [/^Actual length/, '91.0'],
    [/^Cuttable width/, '57'],
  ] as const) {
    const box = await screen.findByRole('textbox', { name: field });
    await userEvent.type(box, value);
    await userEvent.tab();
  }
  await screen.findByText('Grade A · Pass');
  await userEvent.keyboard('{Escape}');
}

describe('capture screen C: tablet layout', () => {
  it('#962 TC3 shows the header bar, the tile pad, the live result, the defects so far and the finish buttons', async () => {
    renderTablet(new SampleCaptureApi());
    expect(
      await screen.findByRole('heading', { name: 'Woven four-point · Roll R-0051 (1 of 6)' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Standard: Woven four-point, version 1')).toBeInTheDocument();
    expect(screen.getByText('Points: tap one')).toBeInTheDocument();
    expect(
      screen.getAllByRole('radiogroup').map((group) => group.getAttribute('aria-label')),
    ).toEqual(['Severity', 'Defect', 'Across the width']);
    expect(screen.queryByRole('combobox', { name: 'Defect' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo last' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save defect' })).toBeInTheDocument();
    expect(screen.getByText('This roll')).toBeInTheDocument();
    expect(screen.getByText('Defects so far')).toBeInTheDocument();
    expect(screen.getByText('Lot so far')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Finish roll and scan next' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Finish lot' })).toBeInTheDocument();
  });

  it('#962 TC3 picks the defect from a tile, which narrows the points the defect takes', async () => {
    renderTablet(new SampleCaptureApi());
    await pickTile('Defect', 'Hole');
    const points = await screen.findByRole('radiogroup', { name: 'Severity' });
    const radios = within(points).getAllByRole('radio');
    expect(radios).toHaveLength(1);
    expect(radios[0]).toHaveAccessibleName('4');
    expect(screen.getByRole('radio', { name: 'Hole' })).toHaveAttribute('aria-checked', 'true');
  });

  it('#962 TC3 sends the chosen defect when Save defect is pressed, lists it, and Undo last voids it', async () => {
    const api = new SampleCaptureApi();
    renderTablet(api);
    await measureRoll();
    await pickTile('Defect', 'Slub');
    await pickTile('Severity', '3');
    await pickTile('Across the width', 'Middle');
    await userEvent.type(await screen.findByRole('textbox', { name: /^At position/ }), '47.5');
    await userEvent.click(screen.getByRole('button', { name: 'Save defect' }));
    await vi.waitFor(() => expect(api.defects).toHaveLength(1));
    expect(recordDefectSchema.safeParse(api.defects[0]).success).toBe(true);
    expect(api.defects[0]).toMatchObject({
      defectCode: 'slub',
      severityClass: 'points_3',
      zone: 'middle',
      along: { value: '47.5', unit: 'MTR' },
    });
    const resultCard = screen.getByRole('heading', { name: 'This roll' }).closest('section');
    expect(resultCard).not.toBeNull();
    expect(
      within(resultCard as HTMLElement).getByRole('heading', { name: 'Defects so far' }),
    ).toBeInTheDocument();
    expect(await within(resultCard as HTMLElement).findByText('47.5 m · Slub')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo last' }));
    await vi.waitFor(() => expect(api.voids).toHaveLength(1));
    expect(api.voids[0]).toMatchObject({ lineKind: 'defect', reason: 'Entered by mistake' });
    await vi.waitFor(() => expect(screen.queryByText('47.5 m · Slub')).not.toBeInTheDocument());
  });

  it('#962 TC3 keeps the desktop form on a screen that is not touch', async () => {
    render(
      <UiKitProvider timeZone="UTC" colorScheme="light">
        <FourPointCaptureScreen
          api={new SampleCaptureApi()}
          requestId={sampleRequestId}
          canCapture
          onFinished={vi.fn()}
        />
      </UiKitProvider>,
    );
    expect(await screen.findByRole('combobox', { name: 'Defect' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save defect' })).not.toBeInTheDocument();
  });

  it('#962 TC3 keeps the roll and the readings in chips in the header bar and edits them in a small dialog', async () => {
    renderTablet(new SampleCaptureApi());
    expect(await screen.findByRole('button', { name: 'Pick a roll' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actual length: not measured' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /^Actual length/ })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^At position/ })).toBeInTheDocument();
    await measureRoll();
    expect(screen.getByRole('button', { name: /^Actual length: 91/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Cuttable width: 57/ })).toBeInTheDocument();
  });

  it('#962 TC3 leads This roll with the big figure and one line of points, length and width', async () => {
    renderTablet(new SampleCaptureApi());
    await measureRoll();
    expect(
      await screen.findByText('points per 100 sq yd · 14 points · 91 m × 57 in'),
    ).toBeInTheDocument();
    expect(screen.getByText('8.9')).toBeInTheDocument();
  });

  it('#962 TC3 picks another roll from the Pick a roll dialog', async () => {
    renderTablet(new SampleCaptureApi());
    await userEvent.click(await screen.findByRole('button', { name: 'Pick a roll' }));
    await userEvent.click(await screen.findByRole('button', { name: 'R-0058' }));
    expect(
      await screen.findByRole('heading', { name: 'Woven four-point · Roll R-0058 (3 of 6)' }),
    ).toBeInTheDocument();
  });

  it('#962 TC3 shows seven defects and a More tile when the catalogue is long, and More shows them all', async () => {
    const api = new SampleCaptureApi();
    const crowded: InspectionSetup = {
      ...sampleSetup,
      defects: Array.from({ length: 9 }, (_, index) => ({
        code: `defect_${String(index)}`,
        label: `Defect ${String(index)}`,
        severityClasses: ['points_1'],
      })),
    };
    api.setup = () => Promise.resolve(crowded);
    renderTablet(api);
    const tiles = await screen.findByRole('radiogroup', { name: 'Defect' });
    expect(within(tiles).getAllByRole('radio')).toHaveLength(7);
    await userEvent.click(within(tiles).getByRole('button', { name: 'More…' }));
    expect(within(tiles).getAllByRole('radio')).toHaveLength(9);
    expect(within(tiles).queryByRole('button', { name: 'More…' })).not.toBeInTheDocument();
  });
});
