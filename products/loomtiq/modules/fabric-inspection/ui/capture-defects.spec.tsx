import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureErrors, recordDefectSchema } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { CommandNotJudgedError } from '@loomtiq/write/envelope';
import { FourPointCaptureScreen } from './capture-screen';
import { sampleRequestId, SampleCaptureApi } from './capture.sample';

afterEach(cleanup);

function renderScreen(api: SampleCaptureApi) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <FourPointCaptureScreen
        api={api}
        requestId={sampleRequestId}
        canCapture
        onFinished={vi.fn()}
      />
    </UiKitProvider>,
  );
}

async function enter(field: RegExp, value: string) {
  const box = await screen.findByRole('textbox', { name: field });
  await userEvent.clear(box);
  await userEvent.type(box, value);
  await userEvent.tab();
}

const alreadySaved = new CommandNotJudgedError(409, 'Used with another body.', 'alreadySaved');
const alreadySavedWords = /already saved the first time/;

async function measureRoll() {
  await enter(/^Actual length/, '91.0');
  await enter(/^Cuttable width/, '57');
  await screen.findByText('Grade A · Pass');
}

async function chooseDefect(label: string) {
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Defect' }));
  fireEvent.click(await screen.findByTitle(label));
}

async function pickTile(group: string, label: string) {
  const tiles = await screen.findByRole('radiogroup', { name: group });
  fireEvent.click(within(tiles).getByRole('radio', { name: label }));
}

async function addSlub(position: string) {
  await pickTile('Points', '3');
  await pickTile('Position', 'MD');
  await userEvent.type(await screen.findByRole('textbox', { name: /^At meter/ }), position);
}

function defectsTable() {
  return screen.findByRole('table', { name: 'Defects' });
}

describe('capture screen B', () => {
  it('#961 TC1 adds a slub of severity 3 in the middle at 47.5 m and shows it with the new live result', async () => {
    const api = new SampleCaptureApi();
    renderScreen(api);
    await measureRoll();
    await addSlub('47.5{Enter}');
    const table = await defectsTable();
    expect(within(table).getByText('47.5 m')).toBeInTheDocument();
    expect(within(table).getByText('Slub')).toBeInTheDocument();
    expect(within(table).getByText('MD')).toBeInTheDocument();
    expect(await screen.findByText('Grade B · Within tolerance')).toBeInTheDocument();
    expect(api.defects).toHaveLength(1);
    expect(recordDefectSchema.safeParse(api.defects[0]).success).toBe(true);
    expect(api.defects[0]).toMatchObject({
      defectCode: 'slub',
      severityClass: 'points_3',
      zone: 'middle',
      along: { value: '47.5', unit: 'MTR' },
    });
    expect(screen.getByRole('textbox', { name: /^At meter/ })).toHaveValue('');
  });

  it('#961 TC2 offers only severity 4 for a hole and has it chosen', async () => {
    renderScreen(new SampleCaptureApi());
    await chooseDefect('Hole');
    const tiles = await screen.findByRole('radiogroup', { name: 'Points' });
    const radios = within(tiles).getAllByRole('radio');
    expect(radios).toHaveLength(1);
    expect(radios[0]).toHaveAccessibleName('4');
    expect(radios[0]).toBeChecked();
  });

  it('#961 TC3 voids the last defect with the reason "Entered by mistake" when Undo last is pressed', async () => {
    const api = new SampleCaptureApi();
    renderScreen(api);
    await measureRoll();
    await addSlub('10{Enter}');
    await screen.findByText('Grade B · Within tolerance');
    await userEvent.type(screen.getByRole('textbox', { name: /^At meter/ }), '20{Enter}');
    await vi.waitFor(() => expect(api.defects).toHaveLength(2));
    await userEvent.click(await screen.findByRole('button', { name: 'Undo last' }));
    await vi.waitFor(() => expect(api.voids).toHaveLength(1));
    expect(api.voids[0]).toMatchObject({ lineKind: 'defect', reason: 'Entered by mistake' });
    const table = await defectsTable();
    await vi.waitFor(() => expect(within(table).queryByText('20 m')).not.toBeInTheDocument());
    expect(within(table).getByText('10 m')).toBeInTheDocument();
  });

  it('#961 TC4 shows the refusal and keeps what was entered in the form', async () => {
    const api = new SampleCaptureApi();
    api.defectRefusal = captureErrors.unitFinished;
    renderScreen(api);
    await measureRoll();
    await addSlub('47.5{Enter}');
    expect(await screen.findByText(captureErrors.unitFinished.message)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^At meter/ })).toHaveValue('47.5');
    expect(screen.getByDisplayValue('points_3')).toBeInTheDocument();
    expect(screen.getByDisplayValue('middle')).toBeInTheDocument();
  });

  it('#961 TC5 refuses Finish while a reading is missing, then finishes and selects the next open roll', async () => {
    const api = new SampleCaptureApi();
    renderScreen(api);
    const finish = await screen.findByRole('button', { name: 'Finish roll and scan next' });
    await userEvent.click(finish);
    expect(await screen.findByText(captureErrors.measurementsMissing.message)).toBeInTheDocument();
    await measureRoll();
    await userEvent.click(screen.getByRole('button', { name: 'Finish roll and scan next' }));
    await vi.waitFor(() => expect(api.finishes).toHaveLength(2));
    expect(await screen.findByRole('button', { name: 'R-0054' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(screen.queryByText(captureErrors.measurementsMissing.message)).not.toBeInTheDocument();
    expect(api.finishes[0]?.commandId).not.toBe(api.finishes[1]?.commandId);
  });

  it('#961 TC6 sends the same command id again when a send got no answer and is tried again', async () => {
    const api = new SampleCaptureApi();
    api.lostDefectAnswers = 1;
    renderScreen(api);
    await measureRoll();
    await addSlub('47.5{Enter}');
    expect(await screen.findByText(/Not saved/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add · Enter' }));
    await vi.waitFor(() => expect(api.defects).toHaveLength(2));
    expect(api.defects[1]?.commandId).toBe(api.defects[0]?.commandId);
    expect(await defectsTable()).toBeInTheDocument();
  });

  it('#975 TC3 a defect that was already saved is said to be saved and ends its command', async () => {
    const api = new SampleCaptureApi();
    const recordDefect = vi.spyOn(api, 'recordDefect').mockRejectedValueOnce(alreadySaved);
    renderScreen(api);
    await measureRoll();
    await addSlub('47.5{Enter}');
    expect(await screen.findByText(alreadySavedWords)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Add · Enter' }));
    await vi.waitFor(() => expect(recordDefect).toHaveBeenCalledTimes(2));
    const [first, second] = recordDefect.mock.calls.map(([command]) => command);
    expect(second?.commandId).not.toBe(first?.commandId);
  });

  it('#975 TC3 a reading that was already saved is said to be saved', async () => {
    const api = new SampleCaptureApi();
    vi.spyOn(api, 'recordResult').mockRejectedValueOnce(alreadySaved);
    renderScreen(api);
    await enter(/^Actual length/, '91.0');
    expect(await screen.findByText(alreadySavedWords)).toBeInTheDocument();
  });

  it('#1077 TC5 a corrected reading is recorded in the same press when its old line was already voided', async () => {
    const api = new SampleCaptureApi();
    renderScreen(api);
    await measureRoll();
    const voidLine = vi.spyOn(api, 'voidLine').mockRejectedValueOnce(alreadySaved);

    await enter(/^Actual length/, '92.5');

    await vi.waitFor(() => expect(api.results).toHaveLength(3));
    expect(api.results[2]?.value).toEqual({ value: '92.5', unit: 'MTR' });
    expect(api.results[2]?.commandId).not.toBe(voidLine.mock.calls[0]?.[0].commandId);
    expect(screen.queryByText(alreadySavedWords)).not.toBeInTheDocument();
  });
});
