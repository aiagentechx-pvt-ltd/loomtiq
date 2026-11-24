import { WorkflowPayloadError, workflowIdValue, workflowPayload } from '../src';

describe('workflow payloads', () => {
  const tenantId = '0190a000-0000-7000-8000-000000000001';

  it('accepts ids, status tokens, and lists of ids', () => {
    expect(workflowPayload('input', { tenantId, branchIds: [tenantId] })).toEqual({
      tenantId,
      branchIds: [tenantId],
    });
    expect(workflowIdValue('waiting-for-approval', 'event.status')).toBe('waiting-for-approval');
  });

  it('rejects an amount, an email address, and free text', () => {
    expect(() => workflowIdValue('10.50', 'input.amount')).toThrow(WorkflowPayloadError);
    expect(() => workflowIdValue('ada@example.com', 'input.email')).toThrow(WorkflowPayloadError);
    expect(() => workflowPayload('message', { note: 'Demo Textiles paid' })).toThrow(
      WorkflowPayloadError,
    );
    expect(() => workflowPayload('input', { branchIds: ['ok', 'two words'] })).toThrow(
      WorkflowPayloadError,
    );
  });
});
