import { seedFromImported } from '@loomtiq/numbering';
import { WriteErrorCode } from '@loomtiq/write';
import {
  createAccountGroup,
  createLedger,
  lookupParties,
  readAccountGroup,
  readGroupTypes,
  readNextGroupNumber,
  setAccountGroupStatus,
  setLedgerStatus,
} from '../../application';
import {
  branchUser,
  chart,
  companyUser,
  companies,
  creditorControl,
  database,
  debtorControl,
  expectWrite,
  home,
  makeGroup,
  makeLedger,
  makeParty,
  reader,
  scoped,
  writer,
} from './finance';

beforeEach(() => database.reset());

describe('account group numbers', () => {
  it('stores a seven-digit group number and its classification in its own field', async () => {
    const group = await makeGroup(chart(), { number: '2101000', name: 'Yarn consumed' });
    expect(group.number).toBe('2101000');
    expect(group.classification).toBe('2');
    expect(group.parentId).toBeNull();
    expect(group.active).toBe(true);
    expect(group.version).toBe(1);
  });

  it.each(['210100', '21010000', '5100000', '0100000', '21A0000', ''])(
    'refuses the group number %j',
    async (number) => {
      const on = chart();
      await expectWrite(
        createAccountGroup(writer(on.user), on.companyId, {
          number,
          name: 'Bad',
          groupType: 'DE',
          parentId: null,
        }),
        WriteErrorCode.invalid,
        'number',
      );
    },
  );

  it('the first digit decides the classification: 1 Income, 2 Expenses, 3 Source of funds, 4 Application of funds', async () => {
    const on = chart();
    const groups = [
      await makeGroup(on, { number: '1100000', groupType: 'DI' }),
      await makeGroup(on, { number: '2100000', groupType: 'DE' }),
      await makeGroup(on, { number: '3100000', groupType: 'LG' }),
      await makeGroup(on, { number: '4100000', groupType: 'AG' }),
    ];
    expect(groups.map((group) => group.classification)).toEqual(['1', '2', '3', '4']);
    expect(readGroupTypes().classifications).toEqual([
      { digit: '1', nature: 'income' },
      { digit: '2', nature: 'expense' },
      { digit: '3', nature: 'liability' },
      { digit: '4', nature: 'asset' },
    ]);
  });

  it('refuses a number already used in the company, and allows it in another company', async () => {
    const { first, second } = companies();
    await makeGroup(chart(first));
    await expectWrite(makeGroup(chart(first)), WriteErrorCode.invalid, 'number');
    await expect(makeGroup(chart(second))).resolves.toMatchObject({ number: '2100000' });
  });

  it('a group sits under its parent: the number starts with the parent digits and differs from it', async () => {
    const on = chart();
    const parent = await makeGroup(on, { number: '2100000' });
    await expect(makeGroup(on, { number: '2101000', parentId: parent.id })).resolves.toMatchObject({
      parentId: parent.id,
    });
    await expectWrite(
      makeGroup(on, { number: '2200000', parentId: parent.id }),
      WriteErrorCode.invalid,
      'number',
    );
    await expectWrite(
      makeGroup(on, { number: '2100000', parentId: parent.id }),
      WriteErrorCode.invalid,
      'number',
    );
  });

  it('refuses a parent that is inactive, or that belongs to another company', async () => {
    const { first, second } = companies();
    const on = chart(first);
    const parent = await makeGroup(on);
    const other = await makeGroup(chart(second));
    await expectWrite(
      makeGroup(on, { number: '2101000', parentId: other.id }),
      WriteErrorCode.invalid,
      'parentId',
    );
    await setAccountGroupStatus(writer(on.user), parent.id, { active: false, version: 1 });
    await expectWrite(
      makeGroup(on, { number: '2101000', parentId: parent.id }),
      WriteErrorCode.invalid,
      'parentId',
    );
  });

  it('suggests the next free number under a parent', async () => {
    const on = chart();
    const call = (query: Record<string, string>) => readNextGroupNumber(reader(on.user), query);
    expect((await call({ companyId: on.companyId, classification: '2' })).number).toBe('2100000');
    await makeGroup(on, { number: '2100000' });
    expect((await call({ companyId: on.companyId, classification: '2' })).number).toBe('2200000');
    const parent = await readAccountGroup(
      reader(on.user),
      (await makeGroup(on, { number: '2200000', groupType: 'IE' })).id,
    );
    expect(
      (await call({ companyId: on.companyId, classification: '2', parentId: parent.id })).number,
    ).toBe('2201000');
  });
});

describe('account group types', () => {
  it.each([
    ['DI', '1100000'],
    ['II', '1200000'],
    ['DE', '2100000'],
    ['IE', '2200000'],
    ['LG', '3100000'],
    ['AG', '4100000'],
  ] as const)('type %s is allowed under its classification (%s)', async (type, number) => {
    await expect(makeGroup(chart(), { number, groupType: type })).resolves.toMatchObject({
      groupType: type,
    });
  });

  it.each([
    ['DI', '2100000'],
    ['II', '3100000'],
    ['DE', '1100000'],
    ['IE', '4100000'],
    ['LG', '2100000'],
    ['AG', '3100000'],
  ] as const)('type %s is refused under %s', async (type, number) => {
    await expectWrite(
      makeGroup(chart(), { number, groupType: type }),
      WriteErrorCode.invalid,
      'groupType',
    );
  });

  it('the six types map to Income, Income, Expense, Expense, Liability and Asset', () => {
    const types = readGroupTypes();
    const natureOf = new Map(types.classifications.map((item) => [item.digit, item.nature]));
    expect(types.types.map((item) => [item.code, natureOf.get(item.classification)])).toEqual([
      ['DI', 'income'],
      ['II', 'income'],
      ['DE', 'expense'],
      ['IE', 'expense'],
      ['LG', 'liability'],
      ['AG', 'asset'],
    ]);
  });
});

describe('ledger codes', () => {
  it('a general ledger is ten digits, the group number and a three-digit serial', async () => {
    const on = chart();
    const group = await makeGroup(on, { number: '2101000', name: 'Yarn consumed' });
    const codes = [
      (await makeLedger(on, group.id)).code,
      (await makeLedger(on, group.id)).code,
      (await makeLedger(on, group.id)).code,
    ];
    expect(codes).toEqual(['2101000001', '2101000002', '2101000003']);
  });

  it.each([
    ['1100000', 'DI', '1'],
    ['2100000', 'DE', '2'],
    ['3200000', 'LG', '3'],
    ['4200000', 'AG', '4'],
  ] as const)(
    'a ledger under group %s starts with %s (Income 1, Expense 2, Liability 3, Asset 4)',
    async (number, type, digit) => {
      const on = chart();
      const group = await makeGroup(on, { number, groupType: type });
      const ledger = await makeLedger(on, group.id);
      expect(ledger.code).toHaveLength(10);
      expect(ledger.code.startsWith(digit)).toBe(true);
      expect(ledger.classification).toBe(digit);
    },
  );

  it('a control account is nine digits, the group number and a two-digit serial', async () => {
    const on = chart();
    const group = await makeGroup(on, {
      number: '3000000',
      name: 'Source of funds',
      groupType: 'LG',
    });
    const first = await makeLedger(on, group.id, { kind: 'control' });
    const second = await makeLedger(on, group.id, { kind: 'control' });
    expect([first.code, second.code]).toEqual(['300000001', '300000002']);
    expect(first.kind).toBe('control');
  });

  it('keeps a series for each group and for each company', async () => {
    const { first, second } = companies();
    const groupA = await makeGroup(chart(first), { number: '2100000' });
    const groupB = await makeGroup(chart(first), { number: '2200000', groupType: 'IE' });
    const groupC = await makeGroup(chart(second), { number: '2100000' });
    expect((await makeLedger(chart(first), groupA.id)).code).toBe('2100000001');
    expect((await makeLedger(chart(first), groupB.id)).code).toBe('2200000001');
    expect((await makeLedger(chart(second), groupC.id)).code).toBe('2100000001');
  });

  it('refuses the 1000th general ledger of a group rather than make an eleven-digit code', async () => {
    const on = chart();
    const group = await makeGroup(on);
    await makeLedger(on, group.id);
    await scoped(on.user, (tx) =>
      seedFromImported(
        tx,
        { companyId: on.companyId, documentType: 'finance-core.ledger.general.2100000' },
        998,
      ),
    );
    await expect(makeLedger(on, group.id)).resolves.toMatchObject({ code: '2100000999' });
    await expectWrite(makeLedger(on, group.id), WriteErrorCode.invalid, 'groupId');
  });

  it('refuses the 100th control account of a group rather than make a ten-digit code', async () => {
    const on = chart();
    const group = await makeGroup(on, { number: '3200000', groupType: 'LG' });
    await makeLedger(on, group.id, { kind: 'control' });
    await scoped(on.user, (tx) =>
      seedFromImported(
        tx,
        { companyId: on.companyId, documentType: 'finance-core.ledger.control.3200000' },
        98,
      ),
    );
    await expect(makeLedger(on, group.id, { kind: 'control' })).resolves.toMatchObject({
      code: '320000099',
    });
    await expectWrite(
      makeLedger(on, group.id, { kind: 'control' }),
      WriteErrorCode.invalid,
      'groupId',
    );
  });

  it('refuses a ledger under an inactive group, or under a group of another company', async () => {
    const { first, second } = companies();
    const on = chart(first);
    const group = await makeGroup(on);
    const foreign = await makeGroup(chart(second));
    await expectWrite(makeLedger(on, foreign.id), WriteErrorCode.invalid, 'groupId');
    await setAccountGroupStatus(writer(on.user), group.id, { active: false, version: 1 });
    await expectWrite(makeLedger(on, group.id), WriteErrorCode.invalid, 'groupId');
  });

  it('rolls the serial back when the write is refused, so there is no gap', async () => {
    const on = chart();
    const group = await makeGroup(on);
    await expect(makeLedger(on, group.id)).resolves.toMatchObject({ code: '2100000001' });
    await expectWrite(
      createLedger(writer(on.user), on.companyId, {
        kind: 'general',
        groupId: group.id,
        name: '   ',
      }),
      WriteErrorCode.invalid,
      'name',
    );
    await expect(makeLedger(on, group.id)).resolves.toMatchObject({ code: '2100000002' });
  });
});

describe('sub-ledger codes', () => {
  it('a creditor is C and six digits', async () => {
    const on = chart();
    const control = await creditorControl(on);
    const codes = [
      (await makeParty(on, control.id, { partyType: 'creditor' })).code,
      (await makeParty(on, control.id, { partyType: 'creditor' })).code,
    ];
    expect(codes).toEqual(['C000001', 'C000002']);
  });

  it('a debtor is D and six digits', async () => {
    const on = chart();
    const control = await debtorControl(on);
    await expect(makeParty(on, control.id, { partyType: 'debtor' })).resolves.toMatchObject({
      code: 'D000001',
    });
  });

  it('an associate is A and six digits, with its own series', async () => {
    const on = chart();
    const control = await creditorControl(on);
    await makeParty(on, control.id, { partyType: 'creditor' });
    await expect(makeParty(on, control.id, { partyType: 'associate' })).resolves.toMatchObject({
      code: 'A000001',
      partyType: 'associate',
    });
  });

  it('a creditor sits under a Liability control account and a debtor under an Asset one', async () => {
    const on = chart();
    const liability = await creditorControl(on);
    const asset = await debtorControl(on);
    await expectWrite(
      makeParty(on, asset.id, { partyType: 'creditor' }),
      WriteErrorCode.invalid,
      'controlAccountId',
    );
    await expectWrite(
      makeParty(on, liability.id, { partyType: 'debtor' }),
      WriteErrorCode.invalid,
      'controlAccountId',
    );
    await expect(makeParty(on, asset.id, { partyType: 'associate' })).resolves.toMatchObject({
      controlAccountId: asset.id,
    });
    await expect(makeParty(on, liability.id, { partyType: 'associate' })).resolves.toMatchObject({
      controlAccountId: liability.id,
    });
  });

  it('refuses a general ledger, an inactive control account, or another company as the control account', async () => {
    const { first, second } = companies();
    const on = chart(first);
    const group = await makeGroup(on, { number: '3200000', groupType: 'LG' });
    const general = await makeLedger(on, group.id);
    const foreign = await creditorControl(chart(second));
    await expectWrite(makeParty(on, general.id), WriteErrorCode.invalid, 'controlAccountId');
    await expectWrite(makeParty(on, foreign.id), WriteErrorCode.invalid, 'controlAccountId');
    const control = await makeLedger(on, group.id, { kind: 'control' });
    await setLedgerStatus(writer(on.user), control.id, { active: false, version: 1 });
    await expectWrite(makeParty(on, control.id), WriteErrorCode.invalid, 'controlAccountId');
  });
});

describe('the requirements do not say who is a customer or a vendor', () => {
  it('a customer is a debtor, and a vendor or property owner is a creditor or an associate', async () => {
    const on = chart();
    const liability = await creditorControl(on);
    const asset = await debtorControl(on);
    await makeParty(on, liability.id, { partyType: 'creditor', name: 'Creditor one' });
    await makeParty(on, liability.id, { partyType: 'associate', name: 'Associate one' });
    await makeParty(on, asset.id, { partyType: 'debtor', name: 'Debtor one' });
    const names = async (role: string) =>
      (await lookupParties(reader(on.user), { role })).rows.map((row) => row.partyType).sort();
    expect(await names('vendor')).toEqual(['associate', 'creditor']);
    expect(await names('property-owner')).toEqual(['associate', 'creditor']);
    expect(await names('customer')).toEqual(['debtor']);
  });
});

describe('scope', () => {
  it('a company user writes in their own company only', async () => {
    const { first, second } = companies();
    const user = companyUser(first);
    await expect(
      createAccountGroup(writer(user), first, {
        number: '2100000',
        name: 'Own',
        groupType: 'DE',
        parentId: null,
      }),
    ).resolves.toBeDefined();
    await expectWrite(
      createAccountGroup(writer(user), second, {
        number: '2100000',
        name: 'Other',
        groupType: 'DE',
        parentId: null,
      }),
      WriteErrorCode.invalid,
      'companyId',
    );
  });

  it('a branch user reads their company but cannot write', async () => {
    const user = branchUser();
    const branch = home().branches.find(
      (item) => user.assignment.level === 'branch' && item.id === user.assignment.branchId,
    );
    const companyId = branch?.companyId ?? companies().first;
    const group = await makeGroup(chart(companyId));
    await expect(readAccountGroup(reader(user), group.id)).resolves.toMatchObject({
      id: group.id,
    });
    await expect(
      createAccountGroup(writer(user), companyId, {
        number: '2200000',
        name: 'Nope',
        groupType: 'IE',
        parentId: null,
      }),
    ).rejects.toMatchObject({ code: 'AUTH-006' });
  });

  it('refuses a write without the key', async () => {
    const on = chart();
    await expect(
      createAccountGroup(writer(on.user, []), on.companyId, {
        number: '2100000',
        name: 'No key',
        groupType: 'DE',
        parentId: null,
      }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
  });
});
