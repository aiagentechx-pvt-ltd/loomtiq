import type { ReactNode } from 'react';
import { availableLocales, type MessageKey } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import {
  BrandHeader,
  LanguageRow,
  LauncherCard,
  LauncherFrame,
  MessageText,
  NoticeLine,
  RecentTiles,
  TapCardRow,
  ViewfinderCard,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import type { AppSettings } from '../settings';
import type { SignOutReason } from './idle-timer';
import type { SessionEnded } from './session-phase';

export interface LauncherProps {
  device: Pick<AppSettings, 'deviceUnitCode' | 'deviceGateName'>;
  /** Shown in the shared-device line. */
  idleMinutes: number;
  connection: Reachability;
  failed: boolean;
  /** Set when the app signed the last person out by itself. */
  ended?: SessionEnded;
  /** What to say or do about this device's enrolment; draws nothing when it is in order. */
  enrolmentNotice: ReactNode;
  /** The button for typing an employee ID; draws nothing where the device takes none. */
  footerAction: ReactNode;
  /** Badge scan; left out where a badge cannot be used. */
  signInCard?: ReactNode;
  /** Tap-card row. Turned off with its reason until that feature gives it. */
  tapCardRow?: ReactNode;
  /** People who signed in recently on this device; left out where they are not known. */
  recentUsers?: ReactNode;
}

const ENDED_TEXT: Record<SignOutReason, MessageKey> = {
  idle: 'floor.idle.signedOut',
  absolute: 'floor.idle.signedOutAbsolute',
};

/** The recent section is turned off, so no tile exists to press; the kit still requires the handler. */
const ignoreSelection = () => undefined;

/** The signed-out screen, laid out as AUTH-Floor. A slot left out is drawn turned off with its reason. */
export function Launcher({
  device,
  idleMinutes,
  connection,
  failed,
  ended,
  enrolmentNotice,
  footerAction,
  signInCard,
  tapCardRow,
  recentUsers,
}: LauncherProps) {
  const { locale, setLocale } = useMobileUi();
  return (
    <LauncherFrame
      unitCode={device.deviceUnitCode}
      connection={connection}
      header={<BrandHeader unitCode={device.deviceUnitCode} gateName={device.deviceGateName} />}
      footer={
        <>
          {footerAction}
          <NoticeLine messageKey="floor.signIn.idleNotice" values={{ minutes: idleMinutes }} />
        </>
      }
    >
      <LanguageRow locales={availableLocales} selectedCode={locale} onSelect={setLocale} />
      {failed && <MessageText messageKey="shell.signIn.failed" />}
      {ended !== undefined && (
        <MessageText
          messageKey={ENDED_TEXT[ended.reason]}
          values={{ minutes: ended.idleMinutes }}
        />
      )}
      {enrolmentNotice}
      <LauncherCard>
        {signInCard ?? <ViewfinderCard offReasonKey="floor.signIn.off.badgeCard" />}
      </LauncherCard>
      {tapCardRow ?? <TapCardRow offReasonKey="floor.signIn.off.tapRow" />}
      {recentUsers ?? (
        <RecentTiles
          people={[]}
          onSelect={ignoreSelection}
          headingKey="floor.recent.title"
          offReasonKey="floor.signIn.off.recent"
        />
      )}
    </LauncherFrame>
  );
}
