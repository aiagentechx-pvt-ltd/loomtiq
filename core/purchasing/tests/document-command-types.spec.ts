import {
  documentCommandTypes,
  importPurchaseOrderCommand,
  saveExpectedReceiptCommand,
  submitExpectedReceiptCommand,
} from '../index';
import { branchId, idleDeps } from './idle-callers';

const idleOptions = {
  branchId,
  companyId: branchId,
  ports: idleDeps().ports,
  granted: new Set<string>(),
};

describe('document command types', () => {
  it("#530 TC3 the document command types are the import, save and submit commands' names", () => {
    const commands = [
      importPurchaseOrderCommand(idleOptions),
      saveExpectedReceiptCommand(idleOptions),
      submitExpectedReceiptCommand(idleOptions),
    ];
    expect(documentCommandTypes).toEqual(
      commands.map((command) => `${command.module}.${command.name}`),
    );
  });
});
