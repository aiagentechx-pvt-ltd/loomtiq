import { useRouteError } from 'react-router';
import { isMissingFile, reloadSeam, UnexpectedError } from '@loomtiq/ui/shell';

/** The root route's error page: it draws any error that no screen boundary caught. */
export function RouteError() {
  const error = useRouteError();
  const code = isMissingFile(error) ? 'SHELL-002' : 'SHELL-001';
  return <UnexpectedError code={code} onReload={() => reloadSeam.reload()} />;
}
