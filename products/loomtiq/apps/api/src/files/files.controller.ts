import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import { Authenticated, AuthError, AuthErrorCode, type PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import {
  completeUpload,
  LocalUploadError,
  requestUpload,
  type FilesDeps,
  type LocalObjectStorage,
} from '@loomtiq/files';
import type { ResolvedScope, ScopeResolver, VerifiedAuthContext } from '@loomtiq/tenancy';
import { WriteError, WriteErrorCode, writeErrorMessage, type WriteCaller } from '@loomtiq/write';
import {
  attachmentSchema,
  uploadTicketSchema,
  type AttachmentData,
  type UploadTicket,
} from '@loomtiq/contracts';
import { FILES_HOST } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

export interface FilesHost {
  db: AppDatabase;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
  files: FilesDeps;
  /** Present when files are stored locally: the API then receives the bytes itself. */
  local?: LocalObjectStorage;
}

interface ContentRequest extends FilesRequest {
  headers: Record<string, string | string[] | undefined>;
  [Symbol.asyncIterator](): AsyncIterator<Uint8Array>;
}

interface FilesRequest {
  accessPrincipal?: {
    loginId: string;
    permissions: ReadonlySet<string>;
    auth: VerifiedAuthContext | null;
    scope: ResolvedScope | null;
  };
}

/**
 * With S3 or Azure the client sends the bytes straight to storage. With local
 * storage it sends them to `PUT :uploadId/content`, which is the only route that reads a body
 * as a stream.
 */
@UseFilters(new WriteErrorFilter())
@Controller('files/uploads')
export class FilesController {
  constructor(@Inject(FILES_HOST) private readonly host: FilesHost) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @Authenticated()
  async start(
    @Req() request: FilesRequest,
    @Body() body: unknown,
  ): Promise<{ data: UploadTicket }> {
    const result = await requestUpload(caller(request, this.host), this.host.files, body);
    return { data: uploadTicketSchema.parse(result.data) };
  }

  @Post(':uploadId/complete')
  @HttpCode(HttpStatus.OK)
  @Authenticated()
  async complete(
    @Req() request: FilesRequest,
    @Param('uploadId') uploadId: string,
  ): Promise<{ data: AttachmentData }> {
    const result = await completeUpload(caller(request, this.host), this.host.files, uploadId);
    return { data: attachmentSchema.parse(result.data) };
  }

  /** The upload link the local adapter hands out. The signed token says what may be uploaded. */
  @Put(':uploadId/content')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Authenticated()
  async content(
    @Req() request: ContentRequest,
    @Param('uploadId') uploadId: string,
    @Query('token') token: unknown,
  ): Promise<void> {
    const local = this.host.local;
    if (!local) {
      throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
    }
    const { auth } = caller(request, this.host);
    try {
      await local.receiveUpload(
        typeof token === 'string' ? token : '',
        uploadId,
        {
          contentLength: header(request, 'content-length'),
          contentType: header(request, 'content-type'),
          stream: request as AsyncIterable<Uint8Array>,
        },
        { tenantId: auth.tenantId, userId: auth.userId },
      );
    } catch (error) {
      if (error instanceof LocalUploadError) {
        throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
          fields: [{ field: error.field, message: error.message }],
        });
      }
      throw error;
    }
  }
}

function caller(request: FilesRequest, host: FilesHost): WriteCaller {
  const principal = request.accessPrincipal;
  if (!principal?.auth) {
    // A signed-in user with no assignment has no scope to write in, as in the org controllers.
    throw new AuthError(AuthErrorCode.missingPermission, 'Missing permission authenticated.');
  }
  return {
    db: host.db,
    catalogue: host.catalogue,
    resolver: host.resolver,
    auth: principal.auth,
    granted: principal.permissions,
    scope: principal.scope,
    actor: { type: 'user', id: principal.auth.userId, label: principal.loginId },
  };
}

function header(request: ContentRequest, name: string): string | undefined {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
}
