import { HttpStatus } from '@nestjs/common';
import { storedFileHeaders } from '@loomtiq/files';

export interface PhotoResponse {
  status: (code: number) => PhotoResponse;
  setHeader: (name: string, value: string | number) => PhotoResponse;
  end: (body: Uint8Array) => void;
}

export function sendPhoto(
  response: PhotoResponse,
  { name, contentType, body }: { name: string; contentType: string; body: Uint8Array },
): void {
  const headers = storedFileHeaders({ name, contentType, sizeInBytes: body.length });
  response.status(HttpStatus.OK);
  Object.entries(headers).forEach(([header, value]) => response.setHeader(header, value));
  response.end(body);
}
