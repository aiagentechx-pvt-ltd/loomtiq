import { externalStepKey, workflowIdFor } from '../src';

describe('workflow ids', () => {
  it('is deterministic per business key', () => {
    expect(workflowIdFor('grn-approve', 'grn-1001')).toBe('grn-approve:grn-1001');
    expect(workflowIdFor('grn-approve', 'grn-1001')).toBe(workflowIdFor('grn-approve', 'grn-1001'));
  });

  it('rejects a bad kind and a bad key', () => {
    expect(() => workflowIdFor('Bad Kind', 'k')).toThrow(/kind/);
    expect(() => workflowIdFor('grn', '')).toThrow(/Business key/);
    expect(() => workflowIdFor('grn', 'has space')).toThrow(/Business key/);
    expect(() => workflowIdFor('grn', 'a'.repeat(181))).toThrow(/Business key/);
  });

  it('builds an idempotency key from the workflow id and the step', () => {
    expect(externalStepKey('grn:1', 'send-email')).toBe('grn:1:send-email');
    expect(() => externalStepKey('', 'send-email')).toThrow(/Workflow id/);
    expect(() => externalStepKey('grn:1', 'Send Email')).toThrow(/slug/);
  });
});
