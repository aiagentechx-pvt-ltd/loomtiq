import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  PayloadTooLargeException,
} from '@nestjs/common';
import { integrationOperationLimits } from '@loomtiq/contracts';
import { invalidRequest } from '../application/refusal';
import type { IntegrationRequest } from './request';
import { WriteErrorFilter } from './write-error.filter';

const BYTES_PER_MEGABYTE = 1024 * 1024;

/** The parts of multer's uploaded file that are used. */
interface UploadedStockFile {
  readonly buffer: Buffer;
  readonly originalname: string;
}

/** A request whose form went through multer, which puts the file on it. */
export interface StockFileRequest extends IntegrationRequest {
  readonly file?: UploadedStockFile;
}

export function uploadedFile({ file }: StockFileRequest): UploadedStockFile {
  if (!file) {
    throw invalidRequest([{ field: 'file', message: 'A stock file is required.' }]);
  }
  return file;
}

/** Multer reads the name as Latin-1, while browsers send UTF-8. */
export function fileNameOf({ originalname }: UploadedStockFile): string {
  return Buffer.from(originalname, 'latin1').toString('utf8');
}

/** Nest answers 413 for a file over the limit before the route runs. This names the file instead. */
@Catch(PayloadTooLargeException)
export class StockFileSizeFilter implements ExceptionFilter {
  catch(_tooLarge: PayloadTooLargeException, host: ArgumentsHost): void {
    const megabytes = integrationOperationLimits.snapshotFileBytesMax / BYTES_PER_MEGABYTE;
    const message = `The stock file is larger than ${megabytes} MB.`;
    new WriteErrorFilter().catch(invalidRequest([{ field: 'file', message }]), host);
  }
}
