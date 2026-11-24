export { SupportModule, type SupportModuleOptions } from './api/support.module';
export {
  changeTicketStatus,
  deliver,
  listTickets,
  openTicketAttachment,
  raiseTicket,
  readTicket,
  type Delivery,
  type DownloadDeps,
  type Requester,
  type SupportCaller,
  type SupportWriteDeps,
  type TicketContext,
} from './application';
export {
  attachmentDisposition,
  deskEdit,
  deskView,
  moduleName,
  permissions,
  postgresSchema,
  ticketsSave,
  ticketsView,
} from './domain';
