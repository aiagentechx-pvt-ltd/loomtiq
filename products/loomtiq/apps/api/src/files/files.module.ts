import {
  Inject,
  Injectable,
  Module,
  type DynamicModule,
  type OnModuleDestroy,
} from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import type { PermissionCatalogue } from '@loomtiq/auth';
import { createDatabase, createPool, type AppDatabase } from '@loomtiq/db';
import {
  passThroughScanHook,
  type ObjectPresigner,
  type LocalObjectStorage,
  type ObjectStorage,
  type ScanHook,
} from '@loomtiq/files';
import type { ScopeResolver } from '@loomtiq/tenancy';
import {
  FILE_UPLOAD_CONTENT_TYPES,
  FILE_UPLOAD_MAX_BYTES,
  FILE_UPLOAD_URL_EXPIRY_SECONDS,
} from '@loomtiq/contracts';
import type { Pool } from 'pg';
import { FilesController, type FilesHost } from './files.controller';
import { FILES_HOST, FILES_OWNS_POOL, FILES_POOL } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

export interface FilesModuleOptions {
  databaseUrl: string;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
  storage: ObjectStorage;
  presigner: ObjectPresigner;
  /** The local adapter, when that is the storage: it receives the browser's upload. */
  local?: LocalObjectStorage;
  /** Defaults to the pass-through hook, which marks every upload clean without reading it. */
  scanHook?: ScanHook;
  db?: AppDatabase;
  pool?: Pool;
}

@Module({})
export class FilesModule {
  static register(options: FilesModuleOptions): DynamicModule {
    const ownsPool = options.pool === undefined;
    const pool = options.pool ?? createPool(options.databaseUrl);
    const host: FilesHost = {
      db: options.db ?? createDatabase(pool),
      catalogue: options.catalogue,
      resolver: options.resolver,
      ...(options.local ? { local: options.local } : {}),
      files: {
        storage: options.storage,
        presigner: options.presigner,
        scanHook: options.scanHook ?? passThroughScanHook,
        policy: {
          allowedContentTypes: FILE_UPLOAD_CONTENT_TYPES,
          maxSizeBytes: FILE_UPLOAD_MAX_BYTES,
          urlExpirySeconds: FILE_UPLOAD_URL_EXPIRY_SECONDS,
        },
      },
    };
    return {
      module: FilesModule,
      controllers: [FilesController],
      providers: [
        { provide: FILES_HOST, useValue: host },
        { provide: FILES_POOL, useValue: pool },
        { provide: FILES_OWNS_POOL, useValue: ownsPool },
        { provide: APP_FILTER, useClass: WriteErrorFilter },
        FilesPoolShutdown,
      ],
    };
  }
}

@Injectable()
class FilesPoolShutdown implements OnModuleDestroy {
  constructor(
    @Inject(FILES_POOL) private readonly pool: Pool,
    @Inject(FILES_OWNS_POOL) private readonly ownsPool: boolean,
  ) {}

  onModuleDestroy(): Promise<void> {
    return this.ownsPool ? this.pool.end() : Promise.resolve();
  }
}
