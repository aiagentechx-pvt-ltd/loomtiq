import type { ReactNode } from 'react';
import { availableLocales } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import {
  BrandHeader,
  LanguageRow,
  LauncherCard,
  LauncherFrame,
  MessageText,
  NoticeLine,
  OutlinedAction,
  RecentTiles,
  TapCardRow,
  ViewfinderCard,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import type { AppSettings } from '../settings';
import { EnrolmentNotice, type EnrolmentNoticeProps } from './enrolment-notice';

export interface LauncherProps extends EnrolmentNoticeProps {
  device: Pick<AppSettings, 'deviceUnitCode' | 'deviceGateName' | 'deviceIdleMinutes'>;
  connection: Reachability;
  onSignIn: () => void;
  /** The sign-in is open in the browser; a second press does nothing. */
  waiting: boolean;
  failed: boolean;
  /** Set when the last person was signed out for being idle this many minutes. */
  idleSignedOutMinutes?: number;
  /** Badge scan. Turned off with its reason until that feature gives it. */
  signInCard?: ReactNode;
  /** Tap-card row. Turned off with its reason until that feature gives it. */
  tapCardRow?: ReactNode;
  /** People who signed in recently on this device. Turned off with its reason until that feature gives it. */
  recentUsers?: ReactNode;
}

/** The recent section is turned off, so no tile exists to press; the kit still requires the handler. */
const ignoreSelection = () => undefined;

/** The signed-out screen, laid out as AUTH-Floor. Badge, tap card and recent users fill their slots later. */
export function Launcher({
  device,
  connection,
  onSignIn,
  waiting,
  failed,
  idleSignedOutMinutes,
  enrolment,
  onEnrol,
  onReadAgain,
  signInCard,
  tapCardRow,
  recentUsers,
}: LauncherProps) {
  const { locale, setLocale } = useMobileUi();
  const pressSignIn = () => {
    if (!waiting) {
      onSignIn();
    }
  };

  return (
    <LauncherFrame
      unitCode={device.deviceUnitCode}
      connection={connection}
      header={<BrandHeader unitCode={device.deviceUnitCode} gateName={device.deviceGateName} />}
      footer={
        <>
          <OutlinedAction
            labelKey={waiting ? 'shell.signIn.signingIn' : 'floor.signIn.passwordAction'}
            onPress={pressSignIn}
          />
          <NoticeLine
            messageKey="floor.signIn.idleNotice"
            values={{ minutes: device.deviceIdleMinutes }}
          />
        </>
      }
    >
      <LanguageRow locales={availableLocales} selectedCode={locale} onSelect={setLocale} />
      {failed && <MessageText messageKey="shell.signIn.failed" />}
      {idleSignedOutMinutes !== undefined && (
        <MessageText messageKey="floor.idle.signedOut" values={{ minutes: idleSignedOutMinutes }} />
      )}
      <EnrolmentNotice enrolment={enrolment} onEnrol={onEnrol} onReadAgain={onReadAgain} />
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
