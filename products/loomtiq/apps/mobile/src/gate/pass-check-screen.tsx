import { useCallback, useState } from 'react';
import { FieldButton, FieldCard, MessageText } from '@loomtiq/mobile-ui';
import { useWhenConnectionReturns } from '../connection/use-when-connection-returns';
import type { ScreenProps } from '../navigation/routes';
import { REGISTER_FAILURE, gateFailureKey } from './gate-failure';
import { InboundPass } from './inbound-pass';
import { OutboundPass } from './outbound-pass';
import { PassFrame, type PassScreenProps } from './pass-page';
import { usePassRow } from './use-pass-details';

function PassCheck(screen: PassScreenProps) {
  const { route, connection } = screen;
  const [round, setRound] = useState(0);
  const readAgain = useCallback(() => setRound((before) => before + 1), []);
  useWhenConnectionReturns(connection, readAgain);
  const pass = usePassRow(route, round);
  if (pass.kind === 'ready' && pass.value !== undefined) {
    const open = { screen, row: pass.value, round, readAgain };
    return pass.value.direction === 'inbound' ? (
      <InboundPass {...open} />
    ) : (
      <OutboundPass {...open} />
    );
  }
  if (pass.kind === 'loading') {
    return (
      <PassFrame screen={screen}>
        <MessageText messageKey="floor.gate.list.loading" />
      </PassFrame>
    );
  }
  return (
    <PassFrame screen={screen}>
      <FieldCard tone="error">
        <MessageText
          messageKey={
            pass.kind === 'failed'
              ? gateFailureKey(pass.error, REGISTER_FAILURE)
              : 'floor.gate.check.gone'
          }
        />
        <FieldButton labelKey="floor.receive.tryAgain" onPress={readAgain} />
      </FieldCard>
    </PassFrame>
  );
}

/** One gate pass, laid out as MOB-GatePass: what stands on it, the guard's checks, and the gate-in or gate-out. */
export function PassCheckScreen(screen: ScreenProps) {
  const { route } = screen;
  // The stack draws this screen for its own route only.
  if (route.name !== 'gatePass') return null;
  return <PassCheck key={route.documentId} {...screen} route={route} />;
}
