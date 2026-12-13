import { describe, expect, it, vi } from 'vitest';
import {
  documentHistoryLimits,
  documentHistoryPaths,
  type DocumentHistoryPage,
} from '@loomtiq/contracts';
import { httpDocumentHistoryApi } from './http-document-history-api';

const documentId = '0199b2a0-7c31-7abc-8def-0000000001d1';
const emptyPage: DocumentHistoryPage = { rows: [], nextPageToken: null };

function replyWith(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('http document history api', () => {
  it.each(['purchaseOrder', 'expectedReceipt', 'goodsReceipt'] as const)(
    'INS-T08 TC4 reads the %s history from its path with the page size and the token',
    async (kind) => {
      const fetchImpl = vi.fn<typeof fetch>();
      fetchImpl.mockResolvedValueOnce(replyWith({ ['data']: emptyPage }));
      fetchImpl.mockResolvedValueOnce(replyWith({ ['data']: emptyPage }));
      const api = httpDocumentHistoryApi(fetchImpl);

      await api.history({ kind, id: documentId });
      await api.history({ kind, id: documentId }, 'next-token');

      const path = documentHistoryPaths[kind].replace('{documentId}', documentId);
      const pageSize = documentHistoryLimits.pageSizeDefault;
      expect(fetchImpl.mock.calls[0]?.[0]).toBe(`${path}?pageSize=${pageSize}`);
      expect(fetchImpl.mock.calls[1]?.[0]).toBe(
        `${path}?pageSize=${pageSize}&pageToken=next-token`,
      );
    },
  );

  it('INS-T08 TC4 rejects a refused read, naming the document', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(replyWith({}, 404));

    await expect(
      httpDocumentHistoryApi(fetchImpl).history({ kind: 'goodsReceipt', id: documentId }),
    ).rejects.toThrow(documentId);
  });
});
