import Constants from 'expo-constants';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import {
  createAuthorizationBrowser,
  createSecureTokenVault,
  createSignInSession,
  type SignInSession,
} from '@loomtiq/mobile-kit';
import { MobileUiProvider } from '@loomtiq/mobile-ui';
import { readSettings, type AppSettings } from './settings';
import { FieldSession } from './sign-in/field-session';
import { StartupError } from './sign-in/startup-error';

async function openSession(settings: AppSettings): Promise<SignInSession> {
  const [vault, browser] = await Promise.all([
    createSecureTokenVault(),
    createAuthorizationBrowser(),
  ]);
  return createSignInSession({
    settings: {
      issuer: settings.iamIssuer,
      clientId: settings.iamNativeClientId,
      redirectUri: settings.iamRedirectUri,
      audience: settings.iamApiAudience,
    },
    vault,
    browser,
  });
}

function SignedInApp({ settings }: { settings: AppSettings }) {
  const [session, setSession] = useState<SignInSession>();

  useEffect(() => {
    openSession(settings).then(setSession);
  }, [settings]);

  return session ? <FieldSession session={session} settings={settings} /> : null;
}

export function App() {
  const result = readSettings(Constants.expoConfig?.extra);

  return (
    <MobileUiProvider>
      <StatusBar />
      {result.ok ? (
        <SignedInApp settings={result.settings} />
      ) : (
        <StartupError settingName={result.settingName} />
      )}
    </MobileUiProvider>
  );
}
