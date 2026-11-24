import { useEffect, useState } from 'react';
import { SessionTimeoutDialog } from '@loomtiq/ui/shell';
import { secondsLeft, type IdleClock } from '../session/idle';
import type { StayResult } from '../session/session';

/** Loaded when the warning first shows. The countdown ticks here, not in the session provider. */
export default function SessionWarning({
  clock,
  onStay,
  onStayed,
  onSignOut,
}: {
  clock: IdleClock;
  onStay: () => Promise<StayResult>;
  onStayed: () => void;
  onSignOut: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <SessionTimeoutDialog
      open
      secondsLeft={secondsLeft(clock, now)}
      busy={busy}
      failed={failed}
      onStay={() => {
        if (busy) {
          return;
        }
        setBusy(true);
        void onStay().then((result) => {
          setBusy(false);
          setFailed(!result.ok && result.code === null);
          if (result.ok) {
            onStayed();
          }
        });
      }}
      onSignOut={onSignOut}
    />
  );
}
