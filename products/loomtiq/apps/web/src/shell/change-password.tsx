import { useMemo } from 'react';
import { ChangePasswordDialog, createHttpPasswordApi } from '@loomtiq/access/ui';

/** Loaded on first open, so the dialog, the form entry and zod stay out of the shell chunk. */
export default function ChangePassword({
  onChanged,
  onClose,
}: {
  onChanged: () => void;
  onClose: () => void;
}) {
  const api = useMemo(() => createHttpPasswordApi(), []);
  return <ChangePasswordDialog open api={api} onChanged={onChanged} onClose={onClose} />;
}
