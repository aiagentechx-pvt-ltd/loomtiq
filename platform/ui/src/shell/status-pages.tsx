import { Button } from 'antd';
import { StateBlock } from '../components/states';
import { useMessages } from '../provider/use-ui';

export function AccessDenied({ code }: { code?: string }) {
  const t = useMessages();
  return (
    <StateBlock
      art="no-access"
      size="page"
      title={t('state.noAccess')}
      note={code ? t('shell.error.code', { code }) : undefined}
    >
      {t('shell.accessDenied.title')}
    </StateBlock>
  );
}

export function UnexpectedError({ code, onReload }: { code: string; onReload?: () => void }) {
  const t = useMessages();
  return (
    <StateBlock
      art="did-not-load"
      size="page"
      title={t('shell.error.unexpected')}
      note={t('shell.error.code', { code })}
      action={
        <Button onClick={onReload ?? (() => window.location.reload())}>
          {t('shell.error.reload')}
        </Button>
      }
    />
  );
}

/**
 * An unknown address inside the shell. The page frame already shows "That page does not exist." as
 * the heading, so this says what to do next and offers a way back.
 */
export function NotFound({ onHome }: { onHome: () => void }) {
  const t = useMessages();
  return (
    <section role="alert" className="lq-not-found">
      <p>{t('shell.notFound.body')}</p>
      <Button type="primary" onClick={onHome}>
        {t('shell.notFound.home')}
      </Button>
    </section>
  );
}

/** A screen that is in the menu but not built yet. */
export function ComingSoon() {
  const t = useMessages();
  return <StateBlock art="first-time" size="page" role="status" title={t('shell.comingSoon.title')} />;
}
