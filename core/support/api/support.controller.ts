import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import { Authenticated, permissionKey, RequirePermission } from '@loomtiq/auth';
import type { TicketData, TicketListData } from '@loomtiq/contracts';
import { storedFileHeaders } from '@loomtiq/files';
import {
  changeTicketStatus,
  deliver,
  listTickets,
  openTicketAttachment,
  raiseTicket,
  readTicket,
} from '../application';
import { deskEdit, ticketsSave, ticketsView } from '../domain/permissions';
import type { SupportDeps } from './deps';
import { readerOf, writerOf, type SupportRequest } from './request';
import { SUPPORT_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

interface DownloadResponse {
  status: (code: number) => DownloadResponse;
  setHeader: (name: string, value: string | number) => DownloadResponse;
  end: (body?: Uint8Array) => void;
}

/** Contract section 4.10. */
@UseFilters(new WriteErrorFilter())
@Controller('support/tickets')
export class SupportController {
  constructor(@Inject(SUPPORT_DEPS) private readonly deps: SupportDeps) {}

  @Get()
  @RequirePermission(permissionKey(ticketsView))
  async list(
    @Req() request: SupportRequest,
    @Query() query: unknown,
  ): Promise<{ data: TicketListData }> {
    return { data: await listTickets(readerOf(request, this.deps), query) };
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(ticketsSave))
  raise(@Req() request: SupportRequest, @Body() body: unknown): Promise<{ data: TicketData }> {
    return raiseTicket(writerOf(request, this.deps), body);
  }

  @Get(':id')
  @RequirePermission(permissionKey(ticketsView))
  async read(
    @Req() request: SupportRequest,
    @Param('id') id: string,
  ): Promise<{ data: TicketData }> {
    return { data: await readTicket(readerOf(request, this.deps), id) };
  }

  @Post(':id/status')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(deskEdit))
  changeStatus(
    @Req() request: SupportRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<{ data: TicketData }> {
    return changeTicketStatus(writerOf(request, this.deps), id, body);
  }

  /**
   * Downloads one attachment of a ticket the caller may read. Cloud storage answers with a redirect
   * to a short-lived signed link; local storage sends the bytes. Only a PNG or JPEG opens in the page; the
   * rest downloads, with the stored type, `nosniff` and a sandboxing policy, because an upload is not trusted.
   */
  @Get(':id/attachments/:attachmentId')
  @Authenticated()
  async download(
    @Req() request: SupportRequest,
    @Param('id') id: string,
    @Param('attachmentId') attachmentId: string,
    @Res() response: DownloadResponse,
  ): Promise<void> {
    const file = await openTicketAttachment(readerOf(request, this.deps), id, attachmentId);
    const delivery = await deliver(this.deps.download, file);
    response.setHeader('cache-control', 'private, no-store');
    if (delivery.kind === 'redirect') {
      response.status(HttpStatus.FOUND).setHeader('location', delivery.url).end();
      return;
    }
    const headers = storedFileHeaders({ ...delivery, sizeInBytes: delivery.body.length });
    response.status(HttpStatus.OK);
    for (const [name, value] of Object.entries(headers)) {
      response.setHeader(name, value);
    }
    response.end(delivery.body);
  }
}
