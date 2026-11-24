import { z } from 'zod';

/** 10 MiB. The API refuses a larger file before the upload starts. */
export const FILE_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;

export const FILE_UPLOAD_CONTENT_TYPES = [
  'image/png',
  'image/jpeg',
  'application/pdf',
  'text/plain',
] as const;

/** A pre-signed upload URL stops working after 10 minutes. */
export const FILE_UPLOAD_URL_EXPIRY_SECONDS = 600;

/** `POST /files/uploads`. A size or type outside the limits is WRITE-001, naming the field. */
export const requestUploadBodySchema = z.object({
  name: z.string().trim().min(1).max(255),
  contentType: z.enum(FILE_UPLOAD_CONTENT_TYPES),
  size: z.number().int().positive().max(FILE_UPLOAD_MAX_BYTES),
});

export type RequestUploadBody = z.infer<typeof requestUploadBodySchema>;

/** Step 1's `data`. The client sends the bytes to `url` with `headers`, unchanged. */
export const uploadTicketSchema = z.object({
  uploadId: z.string().uuid(),
  url: z.string().min(1),
  method: z.literal('PUT'),
  headers: z.record(z.string(), z.string()),
  /** ISO 8601 UTC. */
  expiresAt: z.string(),
});

export type UploadTicket = z.infer<typeof uploadTicketSchema>;

/** Step 3's `data`. A record such as a ticket refers to an attachment by `attachmentId`. */
export const attachmentSchema = z.object({
  attachmentId: z.string().uuid(),
  name: z.string(),
  size: z.number().int().positive(),
  contentType: z.enum(FILE_UPLOAD_CONTENT_TYPES),
});

export type AttachmentData = z.infer<typeof attachmentSchema>;
