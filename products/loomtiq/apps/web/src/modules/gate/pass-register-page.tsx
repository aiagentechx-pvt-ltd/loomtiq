import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { GatePassRegisterRow } from '@loomtiq/contracts';
import {
  httpGateApi,
  isPassTabKey,
  PassRegisterScreen,
  type PassRegisterFilter,
} from '@loomtiq/gate/ui';
import { AccessDenied } from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';
import { usePostingState } from '../integration/posting-state';
import { allows } from '../registry';

/** A pass prints from the page of its document: the receipt's gate pass, or the dispatch's sheet. */
const documentPages = {
  inbound: { permission: 'purchasing.expected-receipt.view', path: '/purchasing/gate-pass' },
  outbound: { permission: 'shipping.dispatch.view', path: '/shipping/dispatches' },
} as const;

function filterIn(params: URLSearchParams): PassRegisterFilter {
  const tab = params.get('tab');
  return { tab: isPassTabKey(tab) ? tab : 'all', search: params.get('search') ?? '' };
}

function paramsOf({ tab, search }: PassRegisterFilter): Record<string, string> {
  return { tab, ...(search === '' ? {} : { search }) };
}

/** Route chunk. The gate pass register loads with this page, not with the shell entry. */
export default function PassRegisterPage() {
  const { menu } = useSession();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // Held here and not read from the address on each key: the address follows in a transition, and
  // the search field would lose keys to it.
  const [filter, setFilter] = useState(() => filterIn(params));
  const [api] = useState(() => httpGateApi());
  const { postings } = usePostingState(menu);

  if (!menu || !allows(menu, 'gate.visit.view')) {
    return <AccessDenied code="AUTH-005" />;
  }

  function changeFilter(next: PassRegisterFilter) {
    setFilter(next);
    setParams(paramsOf(next), { replace: true });
  }

  function openDocumentOf({ direction, document }: GatePassRegisterRow) {
    const page = documentPages[direction];
    if (!allows(menu, page.permission)) {
      return undefined;
    }
    return () => void navigate(`${page.path}/${encodeURIComponent(document.id)}`);
  }

  return (
    <PassRegisterScreen
      api={api}
      filter={filter}
      onFilterChange={changeFilter}
      openDocumentOf={openDocumentOf}
      postings={postings}
    />
  );
}
