import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AllocationBoard,
  httpMaterialRequestApi,
  httpStockCountApi,
  IssueScreen,
  MemoryMaterialRequestApi,
  materialRequestSample,
  MemoryStockCountApi,
  RaiseMaterialRequestScreen,
  StockCountList,
  StockCountScreen,
  stockCountSample,
  stockCountSampleId,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import {
  bodyOf,
  busyGateway,
  expiredSignIn,
  refusalAt,
  signInUnknownWords,
  signInWords,
  unknownWords,
  type FetchStub,
} from '../lost-answer-fixtures';

const beforeMidnight = new Date('2026-12-14T23:59:00.000Z');
const afterMidnight = new Date('2026-12-15T00:01:00.000Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(beforeMidnight);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const [request] = materialRequestSample.requests;
const [counting, review] = stockCountSample.counts;

function show(screenUnderTest: React.ReactNode) {
  render(<UiKitProvider timeZone="UTC">{screenUnderTest}</UiKitProvider>);
}

/** The in-memory reads, with every command sent through the real http client. */
function materialRequestApiOver(fetchImpl: FetchStub) {
  const http = httpMaterialRequestApi(fetchImpl);
  return Object.assign(new MemoryMaterialRequestApi(), {
    allocate: http.allocate,
    issue: http.issue,
    raise: http.raise,
  });
}

function stockCountApiOver(fetchImpl: FetchStub) {
  const http = httpStockCountApi(fetchImpl);
  return Object.assign(new MemoryStockCountApi(), {
    open: http.open,
    record: http.record,
    finish: http.finish,
    post: http.post,
    cancel: http.cancel,
  });
}

function choose(selectName: string, optionTitle: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: selectName }));
  const option = screen.getAllByTitle(optionTitle).at(-1);
  if (option === undefined) {
    throw new Error(`No option ${optionTitle} for ${selectName}.`);
  }
  fireEvent.click(option);
}

const quantityBoxes = () => screen.getAllByRole('textbox', { name: /quantity|counted/i });

async function issueStarted(fetchImpl: FetchStub) {
  const memory = new MemoryMaterialRequestApi();
  await memory.allocate({
    commandId: '0199b2a0-7c31-7abc-8def-990000000001',
    businessDate: '2026-12-14',
    requestLineIds: request.lines.map((line) => line.lineId),
  });
  const http = httpMaterialRequestApi(fetchImpl);
  show(
    <IssueScreen
      api={Object.assign(memory, { issue: http.issue })}
      materialRequestId={request.materialRequestId}
      canIssue
      boardHref="/allocation"
      stockHref="/stock"
    />,
  );
  await screen.findByRole('table', { name: 'Stock held for this request' });
  for (const box of screen.getAllByRole('checkbox')) {
    fireEvent.click(box);
  }
}

async function allocateStarted(fetchImpl: FetchStub) {
  show(
    <AllocationBoard
      api={materialRequestApiOver(fetchImpl)}
      issueHref={(id) => `/issue/${id}`}
      canAllocate
      canRelease={false}
    />,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Allocate 10 m' }));
  await within(await screen.findByRole('dialog')).findByText('Hold 10 m at BIN-1');
}

function showCount(fetchImpl: FetchStub, stockCountId: string) {
  const api = stockCountApiOver(fetchImpl);
  show(
    <StockCountScreen
      api={api}
      stockCountId={stockCountId}
      canRecord
      canReview
      canCancel
      listHref="/counts"
    />,
  );
  return api;
}

async function cancelStarted(fetchImpl: FetchStub) {
  showCount(fetchImpl, counting.stockCountId);
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel count' }));
  await screen.findByRole('dialog');
  choose('Reason', 'Recount needed');
}

async function postStarted(fetchImpl: FetchStub) {
  showCount(fetchImpl, review.stockCountId);
  await screen.findByRole('table', { name: 'Variance review' });
}

async function saveStarted(fetchImpl: FetchStub) {
  showCount(fetchImpl, counting.stockCountId);
  await screen.findByRole('table', { name: 'Count lines' });
  for (const box of quantityBoxes()) {
    fireEvent.change(box, { target: { value: '7' } });
  }
}

async function finishStarted(fetchImpl: FetchStub) {
  const counted = {
    ...counting,
    lines: counting.lines.map((line) => ({
      ...line,
      counted: line.counted ?? { value: '10', unit: line.baseUnit },
    })),
  };
  const api = stockCountApiOver(fetchImpl);
  vi.spyOn(api, 'sheet').mockResolvedValue(counted);
  show(
    <StockCountScreen
      api={api}
      stockCountId={counting.stockCountId}
      canRecord
      canReview={false}
      canCancel={false}
      listHref="/counts"
    />,
  );
  await screen.findByRole('table', { name: 'Count lines' });
}

async function openStarted(fetchImpl: FetchStub) {
  const place = { value: stockCountSampleId('place', 4), label: 'STO-B1' };
  show(
    <StockCountList
      api={stockCountApiOver(fetchImpl)}
      canOpen
      onOpenCount={vi.fn()}
      findPlaces={() => Promise.resolve({ rows: [place], nextPageToken: null })}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Open count' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Add a place' }));
  fireEvent.click(await screen.findByTitle('STO-B1'));
}

async function raiseStarted(fetchImpl: FetchStub) {
  show(
    <RaiseMaterialRequestScreen
      api={materialRequestApiOver(fetchImpl)}
      productionPlaces={[{ value: '0199b2a0-7c31-7abc-8def-770000000001', label: 'PRD-1' }]}
    />,
  );
  await screen.findByRole('table', { name: 'Items requested' });
  choose('Production place', 'PRD-1');
  choose('Item for line 1', 'ITEM-A Item A');
  fireEvent.change(screen.getByRole('textbox', { name: 'Quantity for line 1' }), {
    target: { value: '20' },
  });
}

interface ScreenCase {
  name: string;
  /** Shows the screen, filled in and ready to send. */
  start: (fetchImpl: FetchStub) => Promise<void>;
  button: () => HTMLElement;
  /** What the person could change; empty when the screen has only its button. */
  inputs: () => HTMLElement[];
}

const inDialog = () => within(screen.getByRole('dialog'));

const listedScreens: ScreenCase[] = [
  {
    name: 'issue against a request',
    start: issueStarted,
    button: () => screen.getByRole('button', { name: /Confirm issue/ }),
    inputs: () => [...screen.getAllByRole('checkbox'), ...quantityBoxes()],
  },
  {
    name: 'allocate',
    start: allocateStarted,
    button: () => inDialog().getByRole('button', { name: /Allocate/ }),
    inputs: () => [],
  },
  {
    name: 'cancel a count',
    start: cancelStarted,
    button: () => inDialog().getByRole('button', { name: /Cancel count/ }),
    inputs: () => [inDialog().getByRole('combobox')],
  },
  {
    name: 'post a count',
    start: postStarted,
    button: () => screen.getByRole('button', { name: /Post/ }),
    inputs: () => [],
  },
  {
    name: 'save counted quantities',
    start: saveStarted,
    button: () => screen.getByRole('button', { name: /Save/ }),
    inputs: quantityBoxes,
  },
  {
    name: 'finish counting',
    start: finishStarted,
    button: () => screen.getByRole('button', { name: /Finish counting/ }),
    inputs: quantityBoxes,
  },
];

const otherScreens: ScreenCase[] = [
  {
    name: 'open a count',
    start: openStarted,
    button: () => inDialog().getByRole('button', { name: /Open count/ }),
    inputs: () => [...inDialog().getAllByRole('checkbox'), inDialog().getByRole('combobox')],
  },
  {
    name: 'raise a material request',
    start: raiseStarted,
    button: () => screen.getByRole('button', { name: /Raise request/ }),
    inputs: () => [
      ...screen.getAllByRole('combobox'),
      ...screen.getAllByRole('textbox'),
      screen.getByRole('button', { name: 'Add a line' }),
    ],
  },
];

/** Presses the button once it can be pressed, and waits for the send and its words. */
async function press(screenCase: ScreenCase, fetchImpl: FetchStub, words: string | RegExp) {
  const sentBefore = fetchImpl.mock.calls.length;
  await waitFor(() => {
    expect(screenCase.button()).toBeEnabled();
    expect(screenCase.button().className).not.toMatch(/loading/);
  });
  fireEvent.click(screenCase.button());
  await waitFor(() => {
    expect(fetchImpl).toHaveBeenCalledTimes(sentBefore + 1);
  });
  expect(await screen.findByText(words)).toBeInTheDocument();
}

describe('an inventory command whose answer is lost', () => {
  it.each([...listedScreens, ...otherScreens])(
    '#967 TC1 $name: after a 504 the form is locked and a second press, even after midnight, sends the same command',
    async (screenCase) => {
      const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(busyGateway()));
      await screenCase.start(fetchImpl);

      await press(screenCase, fetchImpl, unknownWords);
      for (const input of screenCase.inputs()) {
        expect(input).toBeDisabled();
      }
      vi.setSystemTime(afterMidnight);
      await press(screenCase, fetchImpl, unknownWords);

      expect(bodyOf(fetchImpl, 0).commandId).toEqual(expect.any(String));
      expect(bodyOf(fetchImpl, 1)).toEqual(bodyOf(fetchImpl, 0));
    },
  );

  it.each([...listedScreens, ...otherScreens])(
    '#967 TC2 $name: a lost answer, then an ended sign-in, then a press after sign-in send the same command',
    async (screenCase) => {
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValueOnce(expiredSignIn())
        .mockResolvedValueOnce(busyGateway());
      await screenCase.start(fetchImpl);

      await press(screenCase, fetchImpl, unknownWords);
      await press(screenCase, fetchImpl, signInUnknownWords);
      for (const input of screenCase.inputs()) {
        expect(input).toBeDisabled();
      }
      await press(screenCase, fetchImpl, unknownWords);

      expect(bodyOf(fetchImpl, 1)).toEqual(bodyOf(fetchImpl, 0));
      expect(bodyOf(fetchImpl, 2)).toEqual(bodyOf(fetchImpl, 0));
    },
  );

  it.each(listedScreens)(
    '#967 TC3 $name: a refusal shows the sentence of its field, unlocks the form and frees the id',
    async (screenCase) => {
      const reason = 'The branch is outside your scope.';
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(busyGateway())
        .mockImplementation(() => Promise.resolve(refusalAt('branch', reason)));
      await screenCase.start(fetchImpl);

      await press(screenCase, fetchImpl, unknownWords);
      await press(screenCase, fetchImpl, reason);
      for (const input of screenCase.inputs()) {
        expect(input).toBeEnabled();
      }
      await press(screenCase, fetchImpl, reason);

      expect(bodyOf(fetchImpl, 1).commandId).toBe(bodyOf(fetchImpl, 0).commandId);
      expect(bodyOf(fetchImpl, 2).commandId).not.toBe(bodyOf(fetchImpl, 1).commandId);
    },
  );

  it.each(['lines.1.quantity', 'lines[1].quantity.value'])(
    '#967 TC3 issue against a request: a refusal at %s shows its message at that line',
    async (field) => {
      const reason = 'The quantity has too many decimals.';
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(refusalAt(field, reason));
      await issueStarted(fetchImpl);

      fireEvent.click(screen.getByRole('button', { name: /Confirm issue/ }));

      const message = await screen.findByText(reason);
      const [, , secondLine] = screen.getAllByRole('row');
      expect(secondLine).toContainElement(message);
    },
  );

  it.each([...listedScreens, ...otherScreens])(
    '#967 TC1 $name: the form is locked while the command is on its way, so what is shown is what was sent',
    async (screenCase) => {
      const fetchImpl = vi.fn<typeof fetch>(() => new Promise(() => undefined));
      await screenCase.start(fetchImpl);

      fireEvent.click(screenCase.button());

      await waitFor(() => {
        expect(fetchImpl).toHaveBeenCalledTimes(1);
      });
      for (const input of screenCase.inputs()) {
        expect(input).toBeDisabled();
      }
    },
  );

  it('#967 TC1 a refused sign-in alone leaves the form open, because nothing can have been saved', async () => {
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(expiredSignIn()));
    await issueStarted(fetchImpl);

    fireEvent.click(screen.getByRole('button', { name: /Confirm issue/ }));

    expect(await screen.findByText(signInWords)).toBeInTheDocument();
    for (const box of quantityBoxes()) {
      expect(box).toBeEnabled();
    }
  });
});
