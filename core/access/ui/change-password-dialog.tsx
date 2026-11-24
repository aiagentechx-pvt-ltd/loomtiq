import { useEffect, useState } from 'react';
import { FormDialog, StatusChip, TextField, type ChipTone } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { PasswordApi, PasswordRules } from './password-api';

export interface ChangePasswordDialogProps {
  open: boolean;
  api: PasswordApi;
  /** The password was changed. The dialog has closed itself. */
  onChanged: () => void;
  onClose: () => void;
}

/** `fields[].message` is a catalogue key. Anything else shows the general rule. */
const SERVER_KEYS: ReadonlySet<string> = new Set<MessageKey>([
  'access.password.error.current',
  'access.password.rule.tooShort',
  'access.password.rule.tooLong',
  'access.password.rule.noUpper',
  'access.password.rule.noLower',
  'access.password.rule.noDigit',
  'access.password.rule.noSpecial',
  'access.password.rule.sameAsCurrent',
  'access.password.rule.recentlyUsed',
]);

type Rules = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; rules: PasswordRules };

type Failure = { kind: 'busy' } | { kind: 'failed'; code: string | null } | null;

interface Errors {
  current?: string;
  next?: string;
  confirm?: string;
}

type ChipState = 'met' | 'unmet' | 'broken';

interface Chip {
  key: string;
  label: string;
  state: ChipState;
}

const CHIP: Record<ChipState, { tone: ChipTone; prefix: MessageKey; mark: string }> = {
  met: { tone: 'success', prefix: 'access.password.chip.met', mark: '✓ ' },
  unmet: { tone: 'neutral', prefix: 'access.password.chip.unmet', mark: '' },
  broken: { tone: 'error', prefix: 'access.password.chip.broken', mark: '✕ ' },
};

/** Counted as `@loomtiq/iam` password-policy counts them, so a chip ticks only what the server accepts. */
function chipsFor(
  rules: PasswordRules,
  current: string,
  next: string,
  t: ReturnType<typeof useMessages>,
): Chip[] {
  const met = (ok: boolean): ChipState => (ok ? 'met' : 'unmet');
  const chips: Chip[] = [
    {
      key: 'length',
      label: t('access.password.chip.length', { minLength: rules.minLength }),
      state: met(next.length >= rules.minLength),
    },
  ];
  if (rules.upper) {
    chips.push({
      key: 'upper',
      label: t('access.password.chip.upper'),
      state: met(/\p{Lu}/u.test(next)),
    });
  }
  if (rules.lower) {
    chips.push({
      key: 'lower',
      label: t('access.password.chip.lower'),
      state: met(/\p{Ll}/u.test(next)),
    });
  }
  if (rules.digit) {
    chips.push({
      key: 'digit',
      label: t('access.password.chip.digit'),
      state: met(/\p{Nd}/u.test(next)),
    });
  }
  if (rules.special) {
    chips.push({
      key: 'special',
      label: t('access.password.chip.special'),
      state: met(/[^\p{L}\p{N}\p{M}\s]/u.test(next)),
    });
  }
  chips.push({
    key: 'notCurrent',
    label: t('access.password.chip.notCurrent'),
    state: next === '' ? 'unmet' : next === current ? 'broken' : 'met',
  });
  return chips;
}

/** Self-service change of the signed-in user's password. */
export function ChangePasswordDialog({ open, api, onChanged, onClose }: ChangePasswordDialogProps) {
  const t = useMessages();
  const [rules, setRules] = useState<Rules>({ kind: 'loading' });
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<Failure>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    let live = true;
    setRules({ kind: 'loading' });
    api.readRules().then(
      (result) => {
        if (live) {
          setRules(result.ok ? { kind: 'ready', rules: result.data } : { kind: 'failed' });
        }
      },
      () => {
        if (live) {
          setRules({ kind: 'failed' });
        }
      },
    );
    return () => {
      live = false;
    };
  }, [api, open]);

  const serverText = (key: string): string => {
    const known = SERVER_KEYS.has(key) ? (key as MessageKey) : 'access.password.rule.other';
    return rules.kind === 'ready'
      ? t(known, { minLength: rules.rules.minLength })
      : t(known === 'access.password.rule.tooShort' ? 'access.password.rule.other' : known);
  };

  const close = () => {
    setCurrent('');
    setNext('');
    setConfirm('');
    setErrors({});
    setFailure(null);
    onClose();
  };

  const submit = async () => {
    const found: Errors = {};
    if (current === '') {
      found.current = t('access.password.error.currentEmpty');
    }
    if (next === '') {
      found.next = t('access.password.error.newEmpty');
    } else if (confirm !== next) {
      found.confirm = t('access.password.error.mismatch');
    }
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length > 0) {
      return;
    }
    setBusy(true);
    try {
      const result = await api.changePassword({ currentPassword: current, newPassword: next });
      if (result.ok) {
        setCurrent('');
        setNext('');
        setConfirm('');
        onChanged();
        return;
      }
      if (result.kind === 'invalid') {
        const join = (field: string) =>
          result.fields
            .filter((item) => item.field === field)
            .map((item) => serverText(item.message))
            .join(' ') || undefined;
        const fromServer: Errors = { current: join('currentPassword'), next: join('newPassword') };
        if (!fromServer.current && !fromServer.next) {
          setFailure({ kind: 'failed', code: 'WRITE-001' });
        }
        setErrors(fromServer);
        return;
      }
      setFailure(result.kind === 'busy' ? { kind: 'busy' } : { kind: 'failed', code: result.code });
    } catch {
      setFailure({ kind: 'failed', code: null });
    } finally {
      setBusy(false);
    }
  };

  const chips = rules.kind === 'ready' ? chipsFor(rules.rules, current, next, t) : [];

  return (
    <FormDialog
      open={open}
      title={t('access.password.change.title')}
      confirmLabel={t('access.password.change.submit')}
      busy={busy}
      onConfirm={() => void submit()}
      onCancel={close}
    >
      <TextField
        labelKey="access.password.field.current"
        name="currentPassword"
        type="password"
        autoComplete="current-password"
        value={current}
        onChange={setCurrent}
        disabled={busy}
        error={errors.current}
      />
      <TextField
        labelKey="access.password.field.new"
        name="newPassword"
        type="password"
        value={next}
        onChange={setNext}
        disabled={busy}
        error={errors.next}
      />
      {rules.kind === 'ready' ? (
        <ul aria-label={t('access.password.rules')}>
          {chips.map((chip) => (
            <li key={chip.key}>
              <span className="lq-frame-sr">{`${t(CHIP[chip.state].prefix)} `}</span>
              <StatusChip tone={CHIP[chip.state].tone}>
                <span aria-hidden="true">{CHIP[chip.state].mark}</span>
                {chip.label}
              </StatusChip>
            </li>
          ))}
        </ul>
      ) : rules.kind === 'failed' ? (
        <p role="status">{t('access.password.rulesFailed')}</p>
      ) : null}
      <TextField
        labelKey="access.password.field.confirm"
        name="confirmPassword"
        type="password"
        value={confirm}
        onChange={setConfirm}
        disabled={busy}
        error={errors.confirm}
      />
      {failure ? (
        <p role="alert">
          {failure.kind === 'busy'
            ? t('access.password.busy')
            : failure.code
              ? t('access.password.failedCode', { code: failure.code })
              : t('access.password.failed')}
        </p>
      ) : null}
    </FormDialog>
  );
}
