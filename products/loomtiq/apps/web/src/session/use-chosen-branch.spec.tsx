import { UiKitProvider } from '@loomtiq/ui/shell';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useChosenBranch } from './use-chosen-branch';

const branchId = '5f0c3f63-1a3c-4d38-9c1f-3a1a3a2a1001';

function wrapper({ children }: { children: ReactNode }) {
  return <UiKitProvider>{children}</UiKitProvider>;
}

/** Records, in order, the default saves and the opens it sees. */
function setUp(saveAnswer: () => Response) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      calls.push(`save ${String(init.body)}`);
      return saveAnswer();
    }),
  );
  const openBranch = vi.fn(async (id: string) => {
    calls.push(`open ${id}`);
  });
  const view = renderHook(() => useChosenBranch(openBranch), { wrapper });
  return { calls, view };
}

afterEach(() => vi.unstubAllGlobals());

describe('the branch chosen after sign-in', () => {
  it('T04 TC3 saves the default before it opens the branch', async () => {
    const { calls, view } = setUp(() => new Response(null, { status: 204 }));
    await act(() => view.result.current.open(branchId, { makeDefault: true }));
    expect(calls).toEqual([`save {"branchId":"${branchId}"}`, `open ${branchId}`]);
    expect(view.result.current.notSaved).toBeNull();
  });

  it('T04 TC3 opens the branch without saving when the default was not asked for', async () => {
    const { calls, view } = setUp(() => new Response(null, { status: 204 }));
    await act(() => view.result.current.open(branchId, { makeDefault: false }));
    expect(calls).toEqual([`open ${branchId}`]);
  });

  it('T04 TC3 keeps the person on the chooser with the message when the default is refused', async () => {
    const refusal = {
      code: 'WRITE-001',
      fields: [{ field: 'branchId', message: 'That branch is not on your list.' }],
    };
    const { calls, view } = setUp(() => new Response(JSON.stringify(refusal), { status: 400 }));
    await act(() => view.result.current.open(branchId, { makeDefault: true }));
    expect(calls).toEqual([`save {"branchId":"${branchId}"}`]);
    expect(view.result.current.notSaved).toBe('That branch is not on your list.');
    expect(view.result.current.saving).toBeNull();
  });

  it('T04 TC3 says the default was not saved, and does not open, when the save did not arrive', async () => {
    const { calls, view } = setUp(() => {
      throw new TypeError('Failed to fetch');
    });
    await act(() => view.result.current.open(branchId, { makeDefault: true }));
    expect(calls).toEqual([`save {"branchId":"${branchId}"}`]);
    expect(view.result.current.notSaved).toBe('The default branch was not saved. Try again.');
  });

  it('T04 TC3 opens without saving when the box is unticked after a failed save', async () => {
    const { calls, view } = setUp(() => new Response(null, { status: 500 }));
    await act(() => view.result.current.open(branchId, { makeDefault: true }));
    await act(() => view.result.current.open(branchId, { makeDefault: false }));
    expect(calls).toEqual([`save {"branchId":"${branchId}"}`, `open ${branchId}`]);
    expect(view.result.current.notSaved).toBeNull();
  });
});
