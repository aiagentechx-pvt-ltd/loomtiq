import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import { AuditHistoryController, type ListHistory } from '../src/api/audit-history.controller';
import type { HistoryAuthorizer } from '../src/api/authorizer';
import { AuditInputError } from '../src/domain/errors';

const subject = {
  module: 'master-data',
  entity: 'style',
  entityId: '018f3c2a-6c2e-7a3a-8b3a-9c0d1e2f3a4b',
};

const principal: VerifiedAuthContext = {
  tenantId: '018f3c2a-6c2e-7a3a-8b3a-9c0d1e2f3a4b',
  userId: '018f3c2a-6c2e-7a3a-8b3a-9c0d1e2f3a4c',
  assignment: { level: 'corporate' },
};

function controller(
  authorizer: HistoryAuthorizer,
  listHistory: ListHistory,
): AuditHistoryController {
  return new AuditHistoryController(authorizer, listHistory);
}

describe('AuditHistoryController', () => {
  it('returns 403 and does not query when the authorizer denies', async () => {
    const listHistory = vi.fn();
    const authorizer: HistoryAuthorizer = { authorize: () => Promise.resolve(null) };
    await expect(
      controller(authorizer, listHistory).history(subject.module, subject.entity, subject.entityId),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(listHistory).not.toHaveBeenCalled();
  });

  it('returns the page when the authorizer allows', async () => {
    const page = { items: [], nextCursor: null };
    const listHistory = vi.fn(() => Promise.resolve(page));
    const authorizer: HistoryAuthorizer = { authorize: () => Promise.resolve(principal) };
    await expect(
      controller(authorizer, listHistory).history(
        subject.module,
        subject.entity,
        subject.entityId,
        '',
        '25',
      ),
    ).resolves.toBe(page);
    expect(listHistory).toHaveBeenCalledWith(principal, {
      ...subject,
      cursor: '',
      limit: '25',
    });
  });

  it('returns 400 for a bad history query', async () => {
    const listHistory = vi.fn(() => Promise.reject(new AuditInputError('cursor is invalid.')));
    const authorizer: HistoryAuthorizer = { authorize: () => Promise.resolve(principal) };
    await expect(
      controller(authorizer, listHistory).history(subject.module, subject.entity, subject.entityId),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
