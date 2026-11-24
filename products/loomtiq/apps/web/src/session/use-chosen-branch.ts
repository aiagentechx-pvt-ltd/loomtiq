import { useMessages } from '@loomtiq/ui/shell';
import { useState } from 'react';

/** Why the default could not be saved, or `null` when it was saved or not asked for. */
async function saveDefault(
  branchId: string,
  makeDefault: boolean,
  fallbackMessage: string,
): Promise<string | null> {
  if (!makeDefault) {
    return null;
  }
  // The full zod arrives only when a person asks for a default, as on the profile page.
  const { setDefaultBranch } = await import('./profile');
  const answer = await setDefaultBranch(branchId);
  return answer.ok ? null : (answer.message ?? fallbackMessage);
}

/**
 * Opens the branch the person chose on the branch step. When they asked for it to be their default,
 * that is saved first. If saving fails the branch does not open: `notSaved` says why, and the person
 * can try again or open the branch without making it their default.
 */
export function useChosenBranch(openBranch: (branchId: string) => Promise<void>) {
  const t = useMessages();
  const [saving, setSaving] = useState<string | null>(null);
  const [notSaved, setNotSaved] = useState<string | null>(null);

  async function open(branchId: string, choice: { makeDefault: boolean }): Promise<void> {
    if (saving !== null) {
      return;
    }
    setNotSaved(null);
    setSaving(branchId);
    let failure: string | null;
    try {
      failure = await saveDefault(branchId, choice.makeDefault, t('profile.branchNotSaved'));
    } finally {
      setSaving(null);
    }
    if (failure !== null) {
      setNotSaved(failure);
      return;
    }
    await openBranch(branchId);
  }

  return { open, saving, notSaved };
}
