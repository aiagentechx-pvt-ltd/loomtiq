import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState } from 'react';
import {
  createPushRegistration,
  createSignInSession,
  type PushRegistration,
  type SignInSession,
} from '@loomtiq/mobile-kit';
import {
  createAuthorizationBrowser,
  createExpoPushPlatform,
  createSecureDeviceCredentialStore,
  createSecurePushStore,
  createSecureTokenVault,
  newUuidV7,
} from '@loomtiq/mobile-kit/device';
import { MobileUiProvider } from '@loomtiq/mobile-ui';
import { readSettings, type AppSettings } from './settings';
import { FieldSession } from './sign-in/field-session';
import { useFieldLanguage } from './language/use-field-language';
import { StartupError } from './sign-in/startup-error';

function openSession(settings: AppSettings): SignInSession {
  return createSignInSession({
    settings: {
      issuer: settings.iamIssuer,
      clientId: settings.iamNativeClientId,
      redirectUri: settings.iamRedirectUri,
      audience: settings.iamApiAudience,
    },
    vault: createSecureTokenVault(),
    browser: createAuthorizationBrowser(),
  });
}

const UNKNOWN_APP_VERSION = 'unknown';

/**
 * Push never shows the person an error, and the app has no diagnostics channel yet, so a push
 * problem (for example no google-services.json before go-live) leaves push off and nothing else.
 */
function ignorePushProblem(): void {}

function pushFor(session: SignInSession, settings: AppSettings) {
  return (openScreen: (screen: string | undefined) => void): PushRegistration =>
    createPushRegistration({
      platform: createExpoPushPlatform(),
      store: createSecurePushStore(),
      apiBaseUrl: settings.apiBaseUrl,
      appVersion: Application.nativeApplicationVersion ?? UNKNOWN_APP_VERSION,
      accessToken: () => session.accessToken(),
      newId: newUuidV7,
      openScreen,
      report: ignorePushProblem,
    });
}

function SignedInApp({ settings }: { settings: AppSettings }) {
  const [session, setSession] = useState<SignInSession>();
  const [deviceStore] = useState(createSecureDeviceCredentialStore);
  const [failure, setFailure] = useState<string>();
  // One registration factory per session: a new one on every render would restart push.
  const openPush = useMemo(
    () => (session ? pushFor(session, settings) : undefined),
    [session, settings],
  );

  useEffect(() => {
    // A device that cannot open secure storage or the browser must say so, not stay blank.
    try {
      setSession(openSession(settings));
    } catch (error) {
      setFailure(String(error));
    }
  }, [settings]);

  if (failure) {
    return <StartupError detailKey="floor.startup.device" values={{ reason: failure }} />;
  }
  return session && openPush ? (
    <FieldSession
      session={session}
      settings={settings}
      deviceStore={deviceStore}
      openPush={openPush}
    />
  ) : null;
}

export function App() {
  const result = readSettings(Constants.expoConfig?.extra);
  const language = useFieldLanguage();

  if (!language.ready) {
    return null;
  }
  return (
    <MobileUiProvider initialLocale={language.initialLocale} onLocaleChange={language.keepLocale}>
      <StatusBar />
      {result.ok ? (
        <SignedInApp settings={result.settings} />
      ) : (
        <StartupError detailKey="floor.startup.setting" values={{ setting: result.settingName }} />
      )}
    </MobileUiProvider>
  );
}
