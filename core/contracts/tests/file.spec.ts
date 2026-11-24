import {
  attachmentSchema,
  FILE_UPLOAD_CONTENT_TYPES,
  FILE_UPLOAD_MAX_BYTES,
  FILE_UPLOAD_URL_EXPIRY_SECONDS,
  requestUploadBodySchema,
  uploadTicketSchema,
} from '../src';

const valid = { name: 'invoice.pdf', contentType: 'application/pdf', size: 1024 };

describe('file upload contract', () => {
  it('fixes the limits the contract states', () => {
    expect(FILE_UPLOAD_MAX_BYTES).toBe(10 * 1024 * 1024);
    expect(FILE_UPLOAD_URL_EXPIRY_SECONDS).toBe(10 * 60);
    expect([...FILE_UPLOAD_CONTENT_TYPES]).toEqual([
      'image/png',
      'image/jpeg',
      'application/pdf',
      'text/plain',
    ]);
  });

  it('accepts a file at the size limit and refuses one byte over, and 11 MB', () => {
    expect(
      requestUploadBodySchema.safeParse({ ...valid, size: FILE_UPLOAD_MAX_BYTES }).success,
    ).toBe(true);
    expect(
      requestUploadBodySchema.safeParse({ ...valid, size: FILE_UPLOAD_MAX_BYTES + 1 }).success,
    ).toBe(false);
    expect(requestUploadBodySchema.safeParse({ ...valid, size: 11 * 1024 * 1024 }).success).toBe(
      false,
    );
  });

  it.each(['image/gif', 'application/zip', 'text/html', ''])('refuses the type "%s"', (type) => {
    expect(requestUploadBodySchema.safeParse({ ...valid, contentType: type }).success).toBe(false);
  });

  it.each([0, -1, 1.5])('refuses the size %s', (size) => {
    expect(requestUploadBodySchema.safeParse({ ...valid, size }).success).toBe(false);
  });

  it('parses the two responses', () => {
    const id = '0198a0a0-0000-7000-8000-000000000001';
    expect(
      uploadTicketSchema.parse({
        uploadId: id,
        url: 'https://storage.example.test/put',
        method: 'PUT',
        headers: { 'content-type': 'application/pdf' },
        expiresAt: '2026-11-22T10:10:00.000Z',
      }).method,
    ).toBe('PUT');
    expect(
      attachmentSchema.parse({
        attachmentId: id,
        name: 'invoice.pdf',
        size: 1024,
        contentType: 'application/pdf',
      }).name,
    ).toBe('invoice.pdf');
  });
});
