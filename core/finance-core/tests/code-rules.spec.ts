import { parseTemplate, renderTemplate } from '@loomtiq/numbering';
import {
  accountGroupTypes,
  financeMessages,
  ledgerLookupQuerySchema,
  partyLookupQuerySchema,
  createAccountGroupSchema,
} from '@loomtiq/contracts';
import {
  classificationNatureOf,
  customerPartyTypes,
  employeeSubLedgerCode,
  expenseAdvanceCode,
  jobWorkerCode,
  groupCompanyCode,
  groupPrefix,
  groupTypeClassification,
  groupTypeFits,
  isControlAccountCode,
  isJobWorkerCode,
  isGeneralLedgerCode,
  isGroupNumber,
  isPartyCode,
  ledgerClassification,
  ledgerCodeLength,
  ledgerSerialWidth,
  partyCodePrefix,
  partySerialWidth,
  personalAdvanceCode,
  propertyOwnerPartyTypes,
  sitsUnder,
  suggestNextGroupNumber,
  vendorPartyTypes,
} from '../domain';

/** Renders a code the way the application does: a numbering template with a prefix. */
function render(template: string, prefix: string, sequence: number): string {
  return renderTemplate(parseTemplate(template), { prefix, sequence });
}

describe('account group numbers', () => {
  it('a group number has seven digits', () => {
    expect(isGroupNumber('1000000')).toBe(true);
    expect(isGroupNumber('100000')).toBe(false);
    expect(isGroupNumber('10000000')).toBe(false);
    expect(isGroupNumber('10000AB')).toBe(false);
  });

  it('1 is Income, 2 Expenses, 3 Source of funds and 4 Application of funds', () => {
    expect(classificationNatureOf).toEqual({
      '1': 'income',
      '2': 'expense',
      '3': 'liability',
      '4': 'asset',
    });
    expect(['1000000', '2000000', '3000000', '4000000'].every(isGroupNumber)).toBe(true);
    expect(isGroupNumber('5000000')).toBe(false);
    expect(isGroupNumber('0000000')).toBe(false);
  });

  it('the request schema refuses a number that is not seven digits starting 1 to 4', () => {
    const body = {
      companyId: '0197f9a0-0000-7000-8000-000000000001',
      name: 'Group',
      groupType: 'DE',
      parentId: null,
    };
    expect(createAccountGroupSchema.safeParse({ ...body, number: '2100000' }).success).toBe(true);
    const bad = createAccountGroupSchema.safeParse({ ...body, number: '9100000' });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]?.message).toBe(financeMessages.numberFormat);
  });
});

describe('account group types', () => {
  it('DI and II are Income, DE and IE are Expense, LG is Liability and AG is Asset', () => {
    expect(groupTypeClassification).toEqual({
      DI: '1',
      II: '1',
      DE: '2',
      IE: '2',
      LG: '3',
      AG: '4',
    });
    expect(accountGroupTypes).toEqual(['DI', 'II', 'DE', 'IE', 'LG', 'AG']);
  });

  it('a type fits only the classification it belongs to', () => {
    expect(groupTypeFits('DI', '1')).toBe(true);
    expect(groupTypeFits('DI', '2')).toBe(false);
    expect(groupTypeFits('IE', '2')).toBe(true);
    expect(groupTypeFits('LG', '4')).toBe(false);
  });
});

describe('sub-ledger codes', () => {
  it('a creditor is C and six digits', () => {
    expect(render(`{prefix}{seq:${partySerialWidth}}`, partyCodePrefix.creditor, 1)).toBe(
      'C000001',
    );
    expect(isPartyCode('creditor', 'C000001')).toBe(true);
    expect(isPartyCode('creditor', 'C00001')).toBe(false);
    expect(isPartyCode('creditor', 'D000001')).toBe(false);
  });

  it('a debtor is D and six digits', () => {
    expect(render(`{prefix}{seq:${partySerialWidth}}`, partyCodePrefix.debtor, 531)).toBe(
      'D000531',
    );
    expect(isPartyCode('debtor', 'D000001')).toBe(true);
    expect(isPartyCode('debtor', 'C000001')).toBe(false);
  });

  it('an associate is A and six digits', () => {
    expect(render(`{prefix}{seq:${partySerialWidth}}`, partyCodePrefix.associate, 27)).toBe(
      'A000027',
    );
    expect(isPartyCode('associate', 'A000001')).toBe(true);
    expect(isPartyCode('associate', 'A0000012')).toBe(false);
  });

  it('a job worker is J, the region zone code and five digits', () => {
    expect(jobWorkerCode('PW', 38)).toBe('JPW00038');
    expect(isJobWorkerCode('JPW00038')).toBe(true);
    expect(isJobWorkerCode('JPW0038')).toBe(false);
    expect(() => jobWorkerCode('PW', 100_000)).toThrow(RangeError);
    expect(() => jobWorkerCode('', 1)).toThrow(RangeError);
  });

  it('an employee code is the company code and the employee code, six digits in all', () => {
    expect(employeeSubLedgerCode('0', '00001')).toBe('000001');
    expect(employeeSubLedgerCode('10', '4382')).toBe('104382');
    expect(() => employeeSubLedgerCode('1', '4382')).toThrow(RangeError);
    expect(() => employeeSubLedgerCode('AB', '1234')).toThrow(RangeError);
  });

  it('an expense advance is EE and the employee code', () => {
    expect(expenseAdvanceCode('000001')).toBe('EE000001');
    expect(() => expenseAdvanceCode('1')).toThrow(RangeError);
  });

  it('a personal advance is EP and the employee code', () => {
    expect(personalAdvanceCode('104382')).toBe('EP104382');
    expect(() => personalAdvanceCode('EP1')).toThrow(RangeError);
  });
});

describe('ledger codes', () => {
  it('a control account is nine digits, the group number and a two-digit serial', () => {
    const template = `{prefix}{seq:${ledgerSerialWidth.control}}`;
    const code = render(template, '3000000', 1);
    expect(code).toBe('300000001');
    expect(code).toHaveLength(ledgerCodeLength.control);
    expect(isControlAccountCode(code)).toBe(true);
    expect(isControlAccountCode('30000001')).toBe(false);
    expect(isControlAccountCode('3000000011')).toBe(false);
  });

  it('a general ledger is ten digits, the group number and a three-digit serial', () => {
    const template = `{prefix}{seq:${ledgerSerialWidth.general}}`;
    const code = render(template, '1000000', 1);
    expect(code).toBe('1000000001');
    expect(code).toHaveLength(ledgerCodeLength.general);
    expect(isGeneralLedgerCode(code)).toBe(true);
    expect(isGeneralLedgerCode('100000001')).toBe(false);
  });

  it('income codes start with 1, expense 2, liability 3 and asset 4', () => {
    expect(ledgerClassification('1000000001')).toBe('1');
    expect(ledgerClassification('2000000001')).toBe('2');
    expect(ledgerClassification('3000000001')).toBe('3');
    expect(ledgerClassification('4000000001')).toBe('4');
    expect(ledgerClassification('5000000001')).toBeNull();
    expect(isGeneralLedgerCode('5000000001')).toBe(false);
    expect(isGeneralLedgerCode('0000000001')).toBe(false);
  });
});

describe('group company', () => {
  it('a group company is G and the branch code, as in G1001', () => {
    expect(groupCompanyCode('1001')).toBe('G1001');
    expect(groupCompanyCode('1001')).toHaveLength(5);
    expect(() => groupCompanyCode('101')).toThrow(RangeError);
  });
});

describe('who may be chosen where', () => {
  it('a customer is a debtor; a vendor and a property owner are a creditor or an associate', () => {
    expect(customerPartyTypes).toEqual(['debtor']);
    expect(vendorPartyTypes).toEqual(['creditor', 'associate']);
    expect(propertyOwnerPartyTypes).toEqual(['creditor', 'associate']);
  });
});

describe('group tree helpers', () => {
  it('reads the leading digits of a group number', () => {
    expect(groupPrefix('2000000')).toBe('2');
    expect(groupPrefix('2100000')).toBe('21');
    expect(groupPrefix('2101000')).toBe('2101');
  });

  it('a group sits under a parent whose leading digits it starts with', () => {
    expect(sitsUnder('2000000', '2100000')).toBe(true);
    expect(sitsUnder('2100000', '2101000')).toBe(true);
    expect(sitsUnder('2100000', '2200000')).toBe(false);
    expect(sitsUnder('2100000', '2100000')).toBe(false);
  });

  it('suggests the next free number at each level', () => {
    expect(suggestNextGroupNumber('2', null, [])).toBe('2100000');
    expect(suggestNextGroupNumber('2', null, ['2100000'])).toBe('2200000');
    expect(suggestNextGroupNumber('2', '2100000', [])).toBe('2101000');
    expect(suggestNextGroupNumber('2', '2100000', ['2101000'])).toBe('2102000');
    expect(suggestNextGroupNumber('2', '2101000', [])).toBe('2101010');
    expect(suggestNextGroupNumber('2', '2101010', [])).toBe('2101011');
    expect(suggestNextGroupNumber('2', '2101011', [])).toBeNull();
  });

  it('says a level is full when its digits run out', () => {
    expect(suggestNextGroupNumber('2', null, ['2900000'])).toBeNull();
  });
});

describe('lookup queries', () => {
  it('takes several values and rejects an unknown one', () => {
    expect(ledgerLookupQuerySchema.parse({ groupType: 'DE, IE ,AG' }).groupType).toEqual([
      'DE',
      'IE',
      'AG',
    ]);
    expect(ledgerLookupQuerySchema.safeParse({ groupType: 'DE,XX' }).success).toBe(false);
    expect(ledgerLookupQuerySchema.parse({}).kind).toBe('general');
    expect(ledgerLookupQuerySchema.parse({}).pageSize).toBe(50);
    expect(ledgerLookupQuerySchema.safeParse({ pageSize: '201' }).success).toBe(false);
  });

  it('takes a role or a party type, not both', () => {
    expect(partyLookupQuerySchema.safeParse({ role: 'vendor' }).success).toBe(true);
    expect(partyLookupQuerySchema.safeParse({ partyType: 'creditor,associate' }).success).toBe(
      true,
    );
    expect(
      partyLookupQuerySchema.safeParse({ role: 'vendor', partyType: 'creditor' }).success,
    ).toBe(false);
  });
});
