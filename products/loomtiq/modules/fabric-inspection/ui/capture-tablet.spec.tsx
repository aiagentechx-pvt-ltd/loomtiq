import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordDefectSchema } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { FourPointCaptureScreen } from './capture-screen';
import { sampleRequestId, SampleCaptureApi } from './capture.sample';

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

async function measureRoll() {
  for (const [field, value] of [
    [/^Actual length/, '91.0'],
    [/^Cuttable width/, '57'],
  ] as const) {
    const box = await screen.findByRole('textbox', { name: field });
    await userEvent.type(box, value);
    await userEvent.tab();
  }
  await screen.findByText('Grade A · Pass');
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
    expect(screen.getByText('Roll result (live)')).toBeInTheDocument();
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
    expect(await screen.findByText('47.5 m · Slub')).toBeInTheDocument();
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
});
