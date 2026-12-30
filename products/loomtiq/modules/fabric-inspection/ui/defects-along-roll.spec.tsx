import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InspectionUnitView, Quantity } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { newCommandId } from '@loomtiq/ui/form';
import { FourPointCaptureScreen } from './capture-screen';
import { sampleRequestId, sampleSetup, SampleCaptureApi } from './capture.sample';
import { DefectsAlongRoll } from './defects-along-roll';

afterEach(cleanup);

const metres = (value: string): Quantity => ({ value, unit: 'MTR' });
const recorded = { recordedBy: 'Asha Rao', recordedAt: '2026-12-01T08:00:00.000Z' };

/** The severity classes in the words of the apparel pack. */
const packCatalogue = {
  ...sampleSetup,
  severityClasses: ['1 point', '2 points', '3 points', '4 points'].map((label, index) => ({
    code: `points_${index + 1}`,
    label,
    hint: null,
  })),
};

/** A roll of 80 m by its own quantity, with a defect of `points` at each place. */
async function rollWith(
  defects: readonly { along: Quantity | null; points: number }[],
  change: Partial<InspectionUnitView> = {},
): Promise<InspectionUnitView> {
  const [unit] = (await new SampleCaptureApi().run()).units;
  if (!unit) throw new Error('The sample has no roll.');
  return {
    ...unit,
    quantity: metres('80'),
    defects: defects.map(({ along, points }) => ({
      lineId: newCommandId(),
      defectCode: 'slub',
      severityClass: `points_${points}`,
      along,
      zone: 'middle',
      photoFileIds: [],
      ...recorded,
    })),
    ...change,
  };
}

function draw(unit: InspectionUnitView) {
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <DefectsAlongRoll unit={unit} catalogue={packCatalogue} unitLabel="Roll" />
    </UiKitProvider>,
  );
}

const marks = () =>
  within(screen.getByRole('list', { name: 'Places of the defects' })).getAllByRole('listitem');
const markTexts = () => marks().map((mark) => mark.textContent);

describe('the defects along the roll', () => {
  it('#2070 TC1 marks each defect at its metre with its points', async () => {
    draw(
      await rollWith([
        { along: metres('12'), points: 2 },
        { along: metres('60'), points: 1 },
      ]),
    );
    expect(markTexts()).toEqual(['At 12 m: 2 points Slub', 'At 60 m: 1 point Slub']);
    const [first, second] = marks();
    expect(first).toHaveStyle({ left: '15%' });
    expect(second).toHaveStyle({ left: '75%' });
    expect(screen.getByText('0 to 80 m')).toBeVisible();
  });

  it('#2070 TC1 takes the measured length before the quantity of the roll', async () => {
    const measurement = {
      lineId: newCommandId(),
      characteristicCode: 'actual_length',
      value: metres('120'),
      ...recorded,
    };
    draw(await rollWith([{ along: metres('60'), points: 4 }], { measurements: [measurement] }));
    expect(marks()[0]).toHaveStyle({ left: '50%' });
  });

  it.each([null, { value: '4', unit: 'H87' }, metres('0')])(
    '#2070 TC2 says that the length is missing when the quantity is %j',
    async (quantity) => {
      draw(await rollWith([{ along: metres('12'), points: 2 }], { quantity }));
      expect(screen.getByRole('status')).toHaveTextContent('The length of the roll is missing');
      expect(screen.queryByRole('list')).toBeNull();
    },
  );

  it('#2070 TC3 marks a voided defect no more', async () => {
    const api = new SampleCaptureApi();
    const [unit] = (await api.run()).units;
    const inspectionUnitId = unit?.inspectionUnitId ?? '';
    const envelope = () => ({
      commandId: newCommandId(),
      businessDate: '2026-12-01',
      inspectionUnitId,
    });
    await api.recordResult({
      ...envelope(),
      characteristicCode: 'actual_length',
      value: metres('80'),
    });
    await api.recordDefect({
      ...envelope(),
      defectCode: 'slub',
      severityClass: 'points_2',
      along: metres('12'),
      zone: 'left',
    });
    render(
      <UiKitProvider timeZone="UTC" colorScheme="light">
        <FourPointCaptureScreen
          api={api}
          requestId={sampleRequestId}
          canCapture
          onFinished={vi.fn()}
        />
      </UiKitProvider>,
    );
    await screen.findByRole('list', { name: 'Places of the defects' });
    expect(markTexts()).toEqual(['At 12 m: 2 Slub']);

    await userEvent.click(screen.getByRole('button', { name: 'Void Slub at 12 m' }));
    await screen.findByText('No defects recorded yet.');
    const strip = screen.getByRole('list', { name: 'Places of the defects' });
    expect(within(strip).queryAllByRole('listitem')).toEqual([]);
  });

  it('#2070 TC4 places a defect given in yards by the exact factor', async () => {
    draw(await rollWith([{ along: { value: '50', unit: 'YRD' }, points: 3 }]));
    expect(markTexts()).toEqual(['At 45.72 m: 3 points Slub']);
    expect(marks()[0]).toHaveStyle({ left: '57.15%' });
  });

  it('#2070 TC5 lists a defect without a place, or past the end, under the drawing', async () => {
    draw(
      await rollWith([
        { along: null, points: 4 },
        { along: metres('85'), points: 1 },
      ]),
    );
    const list = screen.getByRole('list', { name: 'Defects that are not on the drawing' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Slub, 4 points: No place given', 'Slub, 1 point: 85 m is past the end']);
  });
});
