import { useCallback, useEffect, useRef, useState } from 'react';
import type { PersonFloorState } from '@loomtiq/contracts';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { AdminResult } from './admin-api';
import type { BadgePinApi } from './badge-pin-api';
import { presentFailure } from './failure';

/** `stale` marks a state kept from before a refresh that failed. */
export type FloorLoad =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; state: PersonFloorState; stale: boolean };

/**
 * A credential just issued, or null when the same command was answered again: the server shows it
 * once and never again. It lives in the panel's state only, until its dialog closes.
 */
export type ShownSecret =
  | { kind: 'badge'; userId: string; value: string | null }
  | { kind: 'pin'; userId: string; value: string | null; expiresAt: string };

/** The person's state. A refresh that fails keeps the last state it read, marked stale. */
export function useFloorState(api: BadgePinApi, userId: string) {
  const [load, setLoad] = useState<FloorLoad>({ kind: 'loading' });
  const latest = useRef(0);
  const read = useCallback(async () => {
    latest.current += 1;
    const mine = latest.current;
    const keepStale = (previous: FloorLoad): FloorLoad =>
      previous.kind === 'ready' ? { ...previous, stale: true } : { kind: 'failed' };
    try {
      const result = await api.readFloorState(userId);
      if (mine === latest.current) {
        setLoad((previous) =>
          result.ok ? { kind: 'ready', state: result.data, stale: false } : keepStale(previous),
        );
      }
    } catch {
      if (mine === latest.current) {
        setLoad(keepStale);
      }
    }
  }, [api, userId]);
  useEffect(() => {
    setLoad({ kind: 'loading' });
    void read();
  }, [read]);
  return { load, read };
}

/** One request at a time for a section: a refusal shows its message and changes nothing. */
export function useRequest() {
  const t = useMessages();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run<T>(
    request: () => Promise<AdminResult<T>>,
    failureKey: MessageKey,
    onRefused?: (code: string) => void,
  ): Promise<T | null> {
    if (busy) {
      return null;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await request();
      if (!result.ok) {
        setError(presentFailure(result.failure, []).message);
        onRefused?.(result.failure.code);
        return null;
      }
      return result.data;
    } catch {
      setError(t(failureKey));
      return null;
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, run, clearError: () => setError(null) };
}
