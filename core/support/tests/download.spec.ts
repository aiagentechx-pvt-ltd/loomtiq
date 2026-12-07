import { buildObjectKey, InMemoryObjectStorage, type AttachmentFile } from '@loomtiq/files';
import { WriteError, WriteErrorCode } from '@loomtiq/write';
import { deliver } from '../application/download';
import { contextOf, type SupportRequest } from '../api/request';

const tenantId = '0197c9a2-0000-7000-8000-000000000001';

function file(name = 'trace.txt'): AttachmentFile {
  return {
    key: buildObjectKey({ tenantId, folders: ['attachments'], fileId: 'f1', fileName: name }),
    name,
    size: 5,
    contentType: 'text/plain',
  };
}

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
