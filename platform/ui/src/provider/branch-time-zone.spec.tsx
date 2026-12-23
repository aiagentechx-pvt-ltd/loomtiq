import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BranchTimeZoneProvider } from './branch-time-zone';
import { UiKitProvider } from './ui-provider';
import { useBranchClock, useUiKit } from './use-ui';

afterEach(cleanup);

function GateOutTime() {
  const { formatTime } = useBranchClock();
  const { colorScheme } = useUiKit();
  return <p>{`${formatTime('2026-12-01T05:23:00.000Z')} ${colorScheme}`}</p>;
}

describe('BranchTimeZoneProvider', () => {
  it('#1042 TC1 shows an instant in the zone of the branch and keeps the rest of the kit', () => {
    const { container } = render(
      <UiKitProvider colorScheme="dark">
        <BranchTimeZoneProvider timeZone="Asia/Dhaka">
          <GateOutTime />
        </BranchTimeZoneProvider>
      </UiKitProvider>,
    );

    expect(screen.getByText('11:23 dark')).toBeInTheDocument();
    expect(container.querySelectorAll('.lq-root')).toHaveLength(1);
  });

  it('#1042 TC1 a dialog that brings its own kit root keeps the zone of the branch', () => {
    render(
      <UiKitProvider colorScheme="light">
        <BranchTimeZoneProvider timeZone="Asia/Dhaka">
          <UiKitProvider>
            <GateOutTime />
          </UiKitProvider>
        </BranchTimeZoneProvider>
      </UiKitProvider>,
    );

    expect(screen.getByText('11:23 light')).toBeInTheDocument();
  });
});
