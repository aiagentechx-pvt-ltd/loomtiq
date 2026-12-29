import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { capturePaths, inspectionPaths, type InspectionRun } from '@loomtiq/contracts';
import {
  MemoryQualityApi,
  readyRequestSample,
  sampledRunSample,
  samplingSample,
  type QualityDecisionApi,
  type QualityInspectionApi,
} from '@loomtiq/quality/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import DispositionPage from './disposition-page';
import InspectionPage from './inspection-page';

const pageState = vi.hoisted((): { grants: MenuResponse['menus']; api?: QualityDecisionApi } => ({
  grants: [],
}));

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: { menus: pageState.grants } }),
}));

vi.mock('@loomtiq/quality/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/quality/ui')>()),
  httpQualityApi: () => pageState.api,
}));

const photo = new File(['hole'], 'hole.jpg', { type: 'image/jpeg' });

// The capture screen has its own specs; this one only stores a photo through the port it is given.
vi.mock('@loomtiq/fabric-inspection/ui', () => ({
  FourPointCaptureScreen: ({ api }: { api: QualityInspectionApi }) => (
    <button type="button" onClick={() => void api.uploadPhoto?.(photo)}>
      Store a photo
    </button>
  ),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const { requestId } = readyRequestSample;
const decide = { module: 'quality', menu: 'disposition', actions: ['save'] };
const inspect = { module: 'quality', menu: 'inspection', actions: ['save'] };
const approve = { module: 'quality', menu: 'inspection', actions: ['approve'] };

/** Answers the reads of the standards and of the run; anything else is refused. */
function serveRun(run: InspectionRun) {
  const answers = new Map<unknown, unknown>([
    [inspectionPaths.setup, samplingSample.setup],
    [capturePaths.run.replace('{requestId}', requestId), run],
  ]);
  const answer = vi.fn<typeof fetch>((url) =>
    Promise.resolve(
      answers.has(url)
        ? Response.json({ ['data']: answers.get(url) })
        : new Response(null, { status: 404 }),
    ),
  );
  vi.stubGlobal('fetch', answer);
  return answer;
}

function Address() {
  return <p>{`At ${useLocation().pathname}`}</p>;
}

function openPage(path: string, grants: MenuResponse['menus']) {
  pageState.grants = grants;
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/quality/requests/*" element={<DispositionPage />} />
          <Route path="/quality/inspections/*" element={<InspectionPage />} />
        </Routes>
        <Address />
      </MemoryRouter>
    </UiKitProvider>,
  );
}

async function openDecision(run: InspectionRun, grants: MenuResponse['menus']) {
  serveRun(run);
  const unitCount = run.units.length;
  const api = new MemoryQualityApi([
    { ...readyRequestSample, state: 'awaiting_decision', unitCount },
  ]);
  pageState.api = api;
  openPage(`/quality/requests/${requestId}`, grants);
  await screen.findByText('Units inspected');
  return { api, choice: screen.getByRole('radio', { name: 'Hold and inspect more' }) };
}

const { lotResult } = sampledRunSample;
const failedRun: InspectionRun = {
  ...sampledRunSample,
  lotResult: lotResult && { ...lotResult, verdict: 'fail' },
};

describe('sampling on the quality pages', () => {
  it('#2081 TC1 lets a user with the approve right ask for more units of a failed lot', async () => {
    const { choice } = await openDecision(failedRun, [decide, approve]);
    expect(choice).toBeEnabled();
  });

  it('#2081 TC1 TC5 does not let a user without it, and the page works as before', async () => {
    const { choice } = await openDecision(failedRun, [decide]);
    expect(choice).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Reject the lot' })).toBeEnabled();
  });

  it('#2081 TC2 gives the capture screen a port that stores a photo through the file routes', async () => {
    const { standard } = sampledRunSample;
    const answer = serveRun({
      ...sampledRunSample,
      standard: { ...standard, scoringMethodKey: 'four_point' },
    });
    openPage(`/quality/inspections/${requestId}`, [inspect]);
    await userEvent.click(await screen.findByRole('button', { name: 'Store a photo' }));
    expect(answer.mock.lastCall?.[0]).toBe('/files/uploads');
  });

  it('#2081 TC3 opens the request that asks for more units at its own address', async () => {
    const { api, choice } = await openDecision(sampledRunSample, [decide]);
    const decideRequest = vi.spyOn(api, 'decide');
    await userEvent.click(choice);
    await userEvent.type(screen.getByRole('spinbutton', { name: /^Further units/ }), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Ask for more units' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Open the new request' }));
    const outcome = await decideRequest.mock.results[0]?.value;
    const { followUpRequestId } = outcome.result;
    expect(await screen.findByText(`At /quality/requests/${followUpRequestId}`)).toBeVisible();
  });
});
