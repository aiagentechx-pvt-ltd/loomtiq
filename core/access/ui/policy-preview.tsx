import { useMessages } from '@loomtiq/ui/shell';

type Translate = ReturnType<typeof useMessages>;

/** What a new password must have, from the password values as they stand on screen. */
export function passwordRuleLines(
  current: (name: string) => number | boolean | undefined,
  t: Translate,
): string[] {
  const minLength = current('password.minLength');
  const history = current('password.historyCount');
  return [
    ...(typeof minLength === 'number' && Number.isInteger(minLength)
      ? [t('access.policy.preview.minLength', { count: minLength })]
      : []),
    ...(current('password.upper') === true ? [t('access.policy.field.password.upper')] : []),
    ...(current('password.lower') === true ? [t('access.policy.field.password.lower')] : []),
    ...(current('password.digit') === true ? [t('access.policy.field.password.digit')] : []),
    ...(current('password.special') === true ? [t('access.policy.field.password.special')] : []),
    ...(typeof history === 'number' && history > 0
      ? [t('access.policy.preview.history', { count: history })]
      : []),
    t('access.policy.preview.notCurrent'),
  ];
}

/** The password checklist as people will see it, following every change before it is saved. */
export function PolicyPreview({ lines }: { lines: readonly string[] }) {
  const t = useMessages();
  return (
    <aside aria-label={t('access.policy.preview.title')} className="lq-policy-preview">
      <h2>{t('access.policy.preview.title')}</h2>
      <p className="lq-section-note">{t('access.policy.preview.subtitle')}</p>
      <div aria-hidden="true">
        <p className="lq-field-label">{t('access.policy.preview.field')}</p>
        <div className="lq-policy-mask">••••••••</div>
      </div>
      <h3>{t('access.policy.preview.intro')}</h3>
      <ul aria-label={t('access.policy.preview.intro')} className="lq-check-list">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className="lq-section-note">{t('access.policy.preview.help')}</p>
    </aside>
  );
}
