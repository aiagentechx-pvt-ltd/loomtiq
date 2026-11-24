import { Button, Input } from 'antd';
import { useId, useState, type FormEvent } from 'react';
import type { MessageKey } from '../i18n/en';
import { useMessages } from '../provider/use-ui';
import { IconEye, IconEyeOff } from './icons';

export interface SignInValues {
  code: string;
  password: string;
}

interface SignInFormProps {
  /** The returning employee's code. When set, the code field is not shown. */
  knownCode?: string;
  invalid: boolean;
  busy: boolean;
  /** The id of the alert that explains an invalid entry. */
  describedBy?: string;
  /** The submit button's label when not busy. */
  submitKey?: MessageKey;
  onSubmit?: (values: SignInValues) => void;
}

/** Employee code and password. It hands the values to `onSubmit` and sends nothing itself. */
export function SignInForm({
  knownCode,
  invalid,
  busy,
  describedBy,
  submitKey = 'shell.signIn',
  onSubmit,
}: SignInFormProps) {
  const t = useMessages();
  const id = useId();
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const status = invalid ? 'error' : undefined;
  const errorAttrs = invalid
    ? { 'aria-invalid': true as const, 'aria-describedby': describedBy }
    : {};

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy) {
      onSubmit?.({ code: knownCode ?? code, password });
    }
  }

  return (
    <form className="lq-sign-in-form" onSubmit={submit} noValidate>
      {knownCode === undefined ? (
        <div className="lq-sign-in-field">
          <label htmlFor={`${id}-code`}>{t('shell.signIn.code')}</label>
          <Input
            id={`${id}-code`}
            size="large"
            autoComplete="username"
            inputMode="numeric"
            // The only task on the page, so the first field takes focus.
            autoFocus
            value={code}
            onChange={(event) => setCode(event.target.value)}
            status={status}
            disabled={busy}
            {...errorAttrs}
          />
        </div>
      ) : null}
      <div className="lq-sign-in-field">
        <label htmlFor={`${id}-password`}>{t('shell.signIn.password')}</label>
        <Input
          id={`${id}-password`}
          size="large"
          type={visible ? 'text' : 'password'}
          autoComplete="current-password"
          autoFocus={knownCode !== undefined}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          status={status}
          disabled={busy}
          {...errorAttrs}
          suffix={
            <button
              type="button"
              className="lq-sign-in-reveal"
              aria-label={t('shell.signIn.password.show')}
              aria-pressed={visible}
              disabled={busy}
              onClick={() => setVisible((shown) => !shown)}
            >
              {visible ? <IconEyeOff /> : <IconEye />}
            </button>
          }
        />
      </div>
      <Button type="primary" htmlType="submit" size="large" block loading={busy} disabled={busy}>
        {t(busy ? 'shell.signIn.signingIn' : submitKey)}
      </Button>
    </form>
  );
}
