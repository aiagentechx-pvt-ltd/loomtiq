import { createHttpSupportApi, HelpdeskPanel, type HelpdeskPanelProps } from '@loomtiq/access/ui';

/**
 * The Helpdesk's lazy part: the support client and the raise panel. Loaded the first time the
 * Helpdesk menu opens, so the access screens and their form entry stay out of the shell chunk.
 */
const api = createHttpSupportApi();

/** "My tickets" in the menu counts the open ones: `total` of the first page. */
export async function readOpenTicketCount(): Promise<number> {
  const result = await api.listTickets({ scope: 'mine', status: 'open', page: 1, pageSize: 25 });
  if (!result.ok) {
    throw new Error(`GET /support/tickets answered ${result.failure.code}`);
  }
  return result.data.total;
}

export default function HelpdeskPanelChunk(props: Omit<HelpdeskPanelProps, 'api'>) {
  return <HelpdeskPanel api={api} {...props} />;
}
