import Constants from 'expo-constants';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { createSignInSession, type SignInSession } from '@loomtiq/mobile-kit';
import { createAuthorizationBrowser, createSecureTokenVault } from '@loomtiq/mobile-kit/device';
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

function SignedInApp({ settings }: { settings: AppSettings }) {
  const [session, setSession] = useState<SignInSession>();
  const [failure, setFailure] = useState<string>();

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
  return session ? <FieldSession session={session} settings={settings} /> : null;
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
