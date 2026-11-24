import type { StatusBarProps } from '@loomtiq/ui/shell';

function value(env: Readonly<Record<string, unknown>>, name: string): string | undefined {
  const raw = env[name];
  const text = typeof raw === 'string' ? raw.trim() : '';
  return text === '' ? undefined : text;
}

/**
 * The status bar's environment label and version, baked in at build time from
 * `VITE_LOOMTIQ_ENVIRONMENT` (a label such as "Staging"; may be left unset) and
 * `VITE_LOOMTIQ_VERSION`. With neither, there is no status bar. The business date waits for the API.
 */
export function buildStatusBar(
  env: Readonly<Record<string, unknown>> = import.meta.env,
): StatusBarProps | undefined {
  const environment = value(env, 'VITE_LOOMTIQ_ENVIRONMENT');
  const version = value(env, 'VITE_LOOMTIQ_VERSION');
  if (!environment && !version) {
    return undefined;
  }
  return { ...(environment ? { environment } : {}), ...(version ? { version } : {}) };
}

/**
 * The ERP support desk's email for the pages before the shell, baked in at
 * build time from `VITE_LOOMTIQ_SUPPORT_EMAIL`. Unset, the pages leave the email lines out.
 */
export function buildSupportEmail(
  env: Readonly<Record<string, unknown>> = import.meta.env,
): string | undefined {
  return value(env, 'VITE_LOOMTIQ_SUPPORT_EMAIL');
}
