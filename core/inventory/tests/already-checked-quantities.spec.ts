import {
  changeStatusCommandSchema,
  issueToProductionCommandSchema,
  transferCommandSchema,
} from '@loomtiq/contracts';

const envelope = { commandId: '0197c3a0-0000-7000-8000-000000000001', businessDate: '2026-12-21' };
const placedLine = {
  stockKeyId: '0197c3a0-0000-7000-8000-000000000002',
  quantity: { value: '1', unit: 'H87' },
  toLocationId: '0197c3a0-0000-7000-8000-000000000003',
};

describe('quantities already checked', () => {
  it('#968 TC1 cannot be switched on from a request body', () => {
    const body = { ...envelope, lines: [placedLine], quantitiesAlreadyChecked: true };

    expect(transferCommandSchema.parse(body)).not.toHaveProperty('quantitiesAlreadyChecked');
    expect(issueToProductionCommandSchema.parse(body)).not.toHaveProperty(
      'quantitiesAlreadyChecked',
    );
  });

  it('#968 TC1 cannot be switched on from a status change body', () => {
    const body = {
      ...envelope,
      reasonCode: 'write_off',
      dispositionId: null,
      lines: [
        {
          stockKeyId: placedLine.stockKeyId,
          quantity: placedLine.quantity,
          toStatus: 'damaged',
          toStatusReason: null,
        },
      ],
      quantitiesAlreadyChecked: true,
    };

    expect(changeStatusCommandSchema.parse(body)).not.toHaveProperty('quantitiesAlreadyChecked');
  });
});
