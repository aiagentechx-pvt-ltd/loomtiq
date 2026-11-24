import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import { createHttpSupportApi, MyTicketsScreen, TicketDetailScreen } from '@loomtiq/access/ui';
import { useSession } from '../../session/session';
import { allows } from '../registry';

const LIST = '/helpdesk/tickets';

/**
 * Route chunk for My tickets and one ticket. Reading needs the view action: raising alone
 * (`support.tickets.save`) does not show the list.
 */
export default function MyTicketsPage() {
  const session = useSession();
  const navigate = useNavigate();
  const params = useParams();
  const [api] = useState(() => createHttpSupportApi());
  const ticketId = (params['*'] ?? '').split('/').find((part) => part !== '');
  if (!allows(session.menu, 'support.tickets.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  if (ticketId) {
    return (
      <TicketDetailScreen
        key={ticketId}
        api={api}
        ticketId={ticketId}
        listHref={LIST}
        onBack={() => void navigate(LIST)}
      />
    );
  }
  return (
    <MyTicketsScreen
      api={api}
      ticketHref={(id) => `${LIST}/${encodeURIComponent(id)}`}
      onOpen={(id) => void navigate(`${LIST}/${encodeURIComponent(id)}`)}
    />
  );
}
