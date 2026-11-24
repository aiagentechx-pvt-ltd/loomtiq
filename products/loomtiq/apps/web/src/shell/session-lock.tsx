import { useState } from 'react';
import { SignInPage, UiKitProvider, type SignInNotice, type SignInState } from '@loomtiq/ui/shell';
import type { UnlockResult } from '../session/session';

/**
 * The lock screen of a "Keep me logged in" session. It covers the shell, which stays
 * mounted beneath it, so unlocking returns to the screen as it was. Loaded when it first shows.
 */
export default function SessionLock({
  employee,
  idleMinutes,
  onUnlock,
  onNotYou,
}: {
  employee?: { name: string; code: string };
  idleMinutes: number;
  onUnlock: (password: string) => Promise<UnlockResult>;
  onNotYou: () => void;
}) {
  const [state, setState] = useState<SignInState>('returning');
  const [notice, setNotice] = useState<SignInNotice | null>(null);
  // The lock is portalled to the end of body, outside the app's theme root. A nested provider takes
  // the scheme and density from the one around it and gives the lock the kit's variables.
  return (
    <UiKitProvider>
      <div className="lq-lock-layer">
        <SignInPage
          signInHref="/auth/login"
          variant="form"
          unlock={{ idleMinutes }}
          state={state}
          employee={employee}
          notice={notice}
          onNotYou={onNotYou}
          onSubmit={({ password }) => {
            setState('signing-in');
            setNotice(null);
            void onUnlock(password).then((result) => {
              if (result.ok) {
                return;
              }
              setState(result.kind === 'wrong' ? 'wrong' : 'returning');
              setNotice(
                result.kind === 'busy'
                  ? { kind: 'busy' }
                  : result.kind === 'failed'
                    ? { kind: 'failed', code: result.code ?? '' }
                    : null,
              );
            });
          }}
        />
      </div>
    </UiKitProvider>
  );
}
