import { cleanup, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { ApprovalTrail, type ApprovalTrailStep } from './approval-trail';
import { UiKitProvider } from '../provider/ui-provider';

afterEach(cleanup);

const wrap = (steps: readonly ApprovalTrailStep[], scheme: 'light' | 'dark' = 'light') =>
  render(
    <UiKitProvider colorScheme={scheme}>
      <ApprovalTrail steps={steps} />
    </UiKitProvider>,
  );

export const sampleTrail: readonly ApprovalTrailStep[] = [
  {
    key: 'submit',
    kind: 'submitted',
    person: 'Ravi S',
    at: '11:02',
    state: 'done',
  },
  {
    key: 'approve',
    kind: 'approved',
    person: 'Anita P',
    at: '14:20',
    state: 'done',
  },
  {
    key: 'return',
    kind: 'sentBack',
    person: 'Dinesh R',
    at: '15:01',
    state: 'done',
  },
  {
    key: 'wait',
    kind: 'waiting',
    person: 'Meena J',
    at: 'Due 16:00',
    state: 'current',
    yours: true,
  },
];

describe('ApprovalTrail', () => {
  it('#545 TC2 shows submitted, approved, sent back and waiting steps with person and time', () => {
    wrap(sampleTrail);

    expect(screen.getByText('Submitted by Ravi S')).toBeVisible();
    expect(screen.getByText('11:02')).toBeVisible();
    expect(screen.getByText('Approved 14:20')).toBeVisible();
    expect(screen.getByText('Anita P')).toBeVisible();
    expect(screen.getByText('Sent back')).toBeVisible();
    expect(screen.getByText('Dinesh R')).toBeVisible();
    expect(screen.getByText('15:01')).toBeVisible();
    expect(screen.getByText('Waiting on you')).toBeVisible();
    expect(screen.getByText('Meena J')).toBeVisible();
    expect(screen.getByText('Due 16:00')).toBeVisible();
  });

  it('#545 TC2 shows Waiting on you only when the viewer is the current approver', () => {
    wrap([
      ...sampleTrail.slice(0, 3),
      {
        key: 'wait',
        kind: 'waiting',
        person: 'Meena J',
        state: 'current',
        yours: true,
      },
    ]);
    expect(screen.getByText('Waiting on you')).toBeVisible();
    expect(screen.queryByText(/^Waiting$/)).toBeNull();

    cleanup();

    wrap([
      ...sampleTrail.slice(0, 3),
      {
        key: 'wait',
        kind: 'waiting',
        person: 'Meena J',
        state: 'current',
        yours: false,
      },
    ]);
    expect(screen.getByText('Waiting')).toBeVisible();
    expect(screen.queryByText('Waiting on you')).toBeNull();

    cleanup();

    wrap([
      ...sampleTrail.slice(0, 3),
      {
        key: 'wait',
        kind: 'waiting',
        person: 'Meena J',
        state: 'upcoming',
        yours: true,
      },
    ]);
    expect(screen.getByText('Waiting')).toBeVisible();
    expect(screen.queryByText('Waiting on you')).toBeNull();
  });

  it('#545 TC3 announces the current step and names the state in words', () => {
    wrap(sampleTrail);

    expect(screen.getByText('Waiting on you')).toHaveAttribute('aria-current', 'step');
    expect(document.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
    expect(screen.getByText('Submitted by Ravi S')).toBeVisible();
    expect(screen.getByText('Approved 14:20')).toBeVisible();
    expect(screen.getByText('Sent back')).toBeVisible();

    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items).toHaveLength(4);
  });

  it('renders Approved on the lead with the person below when no time is given', () => {
    wrap([
      {
        key: 'approve',
        kind: 'approved',
        person: 'Anita P',
        state: 'done',
      },
    ]);

    expect(screen.getByText('Approved')).toBeVisible();
    expect(screen.getByText('Anita P')).toBeVisible();
  });

  it.each(['light', 'dark'] as const)('has no axe violations in %s', async (scheme) => {
    const { container } = wrap(sampleTrail, scheme);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
