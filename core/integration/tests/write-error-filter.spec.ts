import type { ArgumentsHost } from '@nestjs/common';
import { integrationSetupErrors } from '@loomtiq/contracts';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { WriteErrorFilter } from '../api/write-error.filter';
import { IntegrationRefusal } from '../application/refusal';

function answerTo(failure: WriteError) {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const host = { switchToHttp: () => ({ getResponse: () => ({ status }) }) };
  new WriteErrorFilter().catch(failure, host as unknown as ArgumentsHost);
  return { status: status.mock.calls[0], body: json.mock.calls[0]?.[0] };
}

describe('the answer to a refused command', () => {
  it('#494 TC2 is 422 with the contract code, and names the value', () => {
    const refusal = new IntegrationRefusal(integrationSetupErrors.adapterUnknown, [
      { field: 'adapterKey', detail: 'adapter_z' },
    ]);

    expect(answerTo(refusal)).toMatchObject({
      status: [422],
      body: {
        code: 'adapter_unknown',
        message: 'No adapter with this key is installed.',
        fields: [
          { field: 'adapterKey', message: 'No adapter with this key is installed. (adapter_z)' },
        ],
      },
    });
  });

  it('#494 TC2 keeps the status of any other write failure', () => {
    const notFound = new WriteError(
      WriteErrorCode.notFound,
      writeErrorMessage(WriteErrorCode.notFound),
    );

    expect(answerTo(notFound)).toMatchObject({ status: [404], body: { code: 'WRITE-002' } });
  });
});
