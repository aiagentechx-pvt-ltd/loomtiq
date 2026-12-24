import type { AdapterCapabilities } from '@loomtiq/contracts';
import type { IntegrationAdapter } from '../../index';

/** Why a test adapter refuses a connection without a folder. */
export const FOLDER_MISSING = 'Enter a folder.';

const capabilities: AdapterCapabilities = {
  documentScope: 'whole_document',
  lookupByReference: true,
  returnsDocumentNumber: true,
  reverses: true,
  transferAsPurchaseOrder: false,
  dryRun: false,
  flows: ['goods_receipt', 'transfer', 'adjustment'],
};

function notScripted(): never {
  throw new Error('This test did not script the adapter for the call.');
}

/** An installed adapter for three flows with one required setting, `folder`. A test scripts its calls. */
export function testAdapter(scripted: Partial<IntegrationAdapter> = {}): IntegrationAdapter {
  return {
    key: 'adapter_a',
    labelKey: 'integration.adapter.adapter_a.label',
    capabilities,
    settingFields: [
      {
        key: 'folder',
        labelKey: 'integration.adapter.adapter_a.folder.label',
        hintKey: null,
        kind: 'text',
        choices: [],
        required: true,
      },
    ],
    checkSettings: ({ folder }) => (folder ? [] : [{ key: 'folder', message: FOLDER_MISSING }]),
    test: notScripted,
    send: notScripted,
    findByReference: notScripted,
    ...scripted,
  };
}
