import { ticketListSchema, type TicketData } from '@loomtiq/contracts';

/**
 * The user's own tickets, newest first: the first page of `GET /support/tickets?scope=mine`. Throws on a refused read or a body that is not the contract shape.
 * Loaded on demand: full zod stays off the sign-in path.
 */
export async function readMyTickets(): Promise<TicketData[]> {
  const response = await fetch('/support/tickets?scope=mine&page=1&pageSize=25', {
    credentials: 'same-origin',
  });
  if (!response.ok) {
    throw new Error(`GET /support/tickets answered ${String(response.status)}`);
  }
  const body = (await response.json()) as { data?: unknown };
  return ticketListSchema.parse(body.data).rows;
}
