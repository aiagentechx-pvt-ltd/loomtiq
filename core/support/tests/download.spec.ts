import { buildObjectKey, InMemoryObjectStorage, type AttachmentFile } from '@loomtiq/files';
import { WriteError, WriteErrorCode } from '@loomtiq/write';
import { deliver } from '../application/download';
import { contextOf, type SupportRequest } from '../api/request';
import { attachmentDisposition } from '../domain/download';

const tenantId = '0197c9a2-0000-7000-8000-000000000001';

function file(name = 'trace.txt'): AttachmentFile {
  return {
    key: buildObjectKey({ tenantId, folders: ['attachments'], fileId: 'f1', fileName: name }),
    name,
    size: 5,
    contentType: 'text/plain',
  };
}

describe('attachmentDisposition', () => {
  it('always downloads, with the name quoted', () => {
    expect(attachmentDisposition('trace.txt')).toBe(
      `attachment; filename="trace.txt"; filename*=UTF-8''trace.txt`,
    );
  });

  it('cannot be broken out of by a quote, a slash, a newline or a semicolon', () => {
    const header = attachmentDisposition('a";\r\nSet-Cookie: x=1\\..\\/b.txt');
    expect(header.startsWith('attachment; filename="')).toBe(true);
    expect(header).not.toMatch(/[\r\n]/);
    const plain = /filename="([^"]*)"/.exec(header)?.[1] ?? '';
    expect(plain).not.toMatch(/["\\/;\r\n]/);
    expect(header.split('filename=').length).toBe(2);
  });

  it('keeps a name that is not ASCII in the encoded form only', () => {
    const header = attachmentDisposition('रिपोर्ट.pdf');
    expect(header).toContain(`filename="_`);
    expect(header).toContain(`filename*=UTF-8''%E0%A4%B0`);
  });

  it('falls back to a fixed name when nothing printable is left', () => {
    expect(attachmentDisposition('\u0000\u0001')).toContain('filename="file"');
  });
});

describe('deliver', () => {
  it('redirects to a short-lived signed link for cloud storage', async () => {
    const storage = new InMemoryObjectStorage(() => new Date('2026-11-22T10:00:00Z'));
    const delivery = await deliver({ storage, presigner: storage, local: false }, file());
    expect(delivery.kind).toBe('redirect');
  });

  it('sends the stored bytes for local storage', async () => {
    const storage = new InMemoryObjectStorage();
    const target = file();
    await storage.put(target.key, new TextEncoder().encode('hello'), { contentType: 'text/plain' });
    const delivery = await deliver({ storage, presigner: storage, local: true }, target);
    expect(delivery).toMatchObject({ kind: 'bytes', contentType: 'text/plain', name: 'trace.txt' });
    if (delivery.kind === 'bytes') {
      expect(new TextDecoder().decode(delivery.body)).toBe('hello');
    }
  });

  it('answers not found when the object has gone from local storage', async () => {
    const storage = new InMemoryObjectStorage();
    const error = await deliver({ storage, presigner: storage, local: true }, file()).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(WriteError);
    expect((error as WriteError).code).toBe(WriteErrorCode.notFound);
  });
});

describe('contextOf', () => {
  function requestWith(headers: SupportRequest['headers']): SupportRequest {
    return { headers };
  }

  it('takes the screen from the path of the referring page and drops its query', () => {
    expect(
      contextOf(
        requestWith({ referer: 'https://erp.example.test/workforce/employees/104382?tab=exit&token=abc' }),
      ),
    ).toEqual({ screen: '/workforce/employees/104382', recordRef: null, requestId: null });
  });

  it('takes the request reference from X-Request-Id', () => {
    expect(contextOf(requestWith({ 'x-request-id': ' req-42 ' })).requestId).toBe('req-42');
  });

  it('leaves both empty when the request says nothing, or something that is not a URL', () => {
    expect(contextOf(requestWith({}))).toEqual({ screen: null, recordRef: null, requestId: null });
    expect(contextOf(requestWith({ referer: 'not a url' })).screen).toBeNull();
  });
});
