import {
  outboundRecordKinds,
  type AdapterCapabilities,
  type AdapterSettingField,
} from '@loomtiq/contracts';
import { fileFormats } from './file-settings';

export const fileCapabilities: AdapterCapabilities = {
  documentScope: 'whole_document',
  lookupByReference: true,
  returnsDocumentNumber: false,
  reverses: true,
  transferAsPurchaseOrder: false,
  dryRun: false,
  flows: [...outboundRecordKinds],
};

export const fileSettingFields: AdapterSettingField[] = [
  {
    key: 'folder',
    labelKey: 'integration.adapter.file.folder',
    hintKey: 'integration.adapter.file.folder_hint',
    kind: 'text',
    choices: [],
    required: true,
  },
  {
    key: 'format',
    labelKey: 'integration.adapter.file.format',
    hintKey: null,
    kind: 'choice',
    choices: [...fileFormats],
    required: true,
  },
];
