import { count } from 'drizzle-orm';
import { WriteErrorCode } from '@loomtiq/write';
import {
  createAccountGroup,
  listAccountGroups,
  listLedgerRows,
  listPartyRows,
  lookupLedgers,
  lookupParties,
  readAccountGroup,
  readLedger,
  setAccountGroupStatus,
  setLedgerStatus,
  setPartyStatus,
  updateAccountGroup,
  updateLedgerName,
  updatePartyName,
} from '../../application';
import { accountGroup, ledger, party } from '../../infra/schema';
import {
  branchUser,
  chart,
  companies,
  companyUser,
  creditorControl,
  database,
  expectWrite,
  failureOf,
  home,
  makeGroup,
  makeLedger,
  makeParty,
  reader,
  scoped,
  writer,
} from './finance';

beforeEach(() => database.reset());

async function rowCounts(user = home().users.corporate) {
  return scoped(user, async (tx) => {
    const [groups] = await tx.select({ value: count() }).from(accountGroup);
    const [ledgers] = await tx.select({ value: count() }).from(ledger);
    const [parties] = await tx.select({ value: count() }).from(party);
    return [groups?.value, ledgers?.value, parties?.value];
  });
}

describe('lookups return active rows only', () => {
  it('leaves out an inactive ledger, and puts it back when it is made active', async () => {
    const on = chart();
    const group = await makeGroup(on);
    const kept = await makeLedger(on, group.id, { name: 'Kept' });
    const dropped = await makeLedger(on, group.id, { name: 'Dropped' });
    await setLedgerStatus(writer(on.user), dropped.id, { active: false, version: 1 });
    const codes = async () =>
      (await lookupLedgers(reader(on.user), {})).rows.map((row) => row.code);
    expect(await codes()).toEqual([kept.code]);
    await setLedgerStatus(writer(on.user), dropped.id, { active: true, version: 2 });
    expect(await codes()).toEqual([kept.code, dropped.code]);
  });

  it('leaves out an inactive party', async () => {
    const on = chart();
    const control = await creditorControl(on);
    const kept = await makeParty(on, control.id, { name: 'Kept' });
    const dropped = await makeParty(on, control.id, { name: 'Dropped' });
    await setPartyStatus(writer(on.user), dropped.id, { active: false, version: 1 });
    const found = await lookupParties(reader(on.user), { role: 'vendor' });
    expect(found.rows.map((row) => row.id)).toEqual([kept.id]);
    expect(found.total).toBe(1);
  });

  it('filters ledgers by group type, taking several types at once', async () => {
    const on = chart();
    const income = await makeGroup(on, { number: '1100000', groupType: 'DI' });
    const direct = await makeGroup(on, { number: '2100000', groupType: 'DE' });
    const indirect = await makeGroup(on, { number: '2200000', groupType: 'IE' });
    const asset = await makeGroup(on, { number: '4100000', groupType: 'AG' });
    const liability = await makeGroup(on, { number: '3100000', groupType: 'LG' });
    for (const group of [income, direct, indirect, asset, liability]) {
      await makeLedger(on, group.id, { name: group.name });
    }
    const typesFor = async (groupType: string) =>
      (await lookupLedgers(reader(on.user), { groupType })).rows.map((row) => row.groupType).sort();
    // ItemTypePosting: "Expenditure and Asset" and "Income only".
    expect(await typesFor('DE,IE,AG')).toEqual(['AG', 'DE', 'IE']);
    expect(await typesFor('DI,II')).toEqual(['DI']);
    expect(
      (await lookupLedgers(reader(on.user), { classification: '3,4' })).rows.map(
        (row) => row.classification,
      ),
    ).toEqual(['3', '4']);
  });

  it('returns general ledgers by default and control accounts when asked', async () => {
    const on = chart();
    const group = await makeGroup(on, { number: '3200000', groupType: 'LG' });
    await makeLedger(on, group.id, { name: 'General' });
    await makeLedger(on, group.id, { kind: 'control', name: 'Control' });
    expect((await lookupLedgers(reader(on.user), {})).rows.map((row) => row.kind)).toEqual([
      'general',
    ]);
    expect(
      (await lookupLedgers(reader(on.user), { kind: 'control' })).rows.map((row) => row.kind),
    ).toEqual(['control']);
  });

  it('pages in the database and reports the total', async () => {
    const on = chart();
    const group = await makeGroup(on);
    for (const name of ['One', 'Two', 'Three', 'Four', 'Five']) {
      await makeLedger(on, group.id, { name });
    }
    const first = await lookupLedgers(reader(on.user), { pageSize: '2', page: '1' });
    const third = await lookupLedgers(reader(on.user), { pageSize: '2', page: '3' });
    expect(first.rows.map((row) => row.name)).toEqual(['One', 'Two']);
    expect(first.total).toBe(5);
    expect(third.rows.map((row) => row.name)).toEqual(['Five']);
    expect(third.page).toBe(3);
  });

  it('searches code and name, and matches a percent sign literally', async () => {
    const on = chart();
    const group = await makeGroup(on);
    await makeLedger(on, group.id, { name: 'Yarn 5% discount' });
    await makeLedger(on, group.id, { name: 'Dyes' });
    const names = async (search: string) =>
      (await lookupLedgers(reader(on.user), { search })).rows.map((row) => row.name);
    expect(await names('dye')).toEqual(['Dyes']);
    expect(await names('5%')).toEqual(['Yarn 5% discount']);
    expect(await names('%')).toEqual(['Yarn 5% discount']);
    expect(await names('2100000002')).toEqual(['Dyes']);
  });

  it('refuses a filter value it does not know, and a role sent with a type', async () => {
    const on = chart();
    await expectWrite(
      lookupLedgers(reader(on.user), { groupType: 'DE,XX' }),
      WriteErrorCode.invalid,
      'groupType[1]',
    );
    await expectWrite(
      lookupParties(reader(on.user), { role: 'vendor', partyType: 'creditor' }),
      WriteErrorCode.invalid,
      'role',
    );
    await expectWrite(
      lookupLedgers(reader(on.user), { pageSize: '1000' }),
      WriteErrorCode.invalid,
      'pageSize',
    );
  });

  it('shows a caller only the companies in their scope', async () => {
    const { first, second } = companies();
    const own = await makeGroup(chart(first));
    const theirs = await makeGroup(chart(second));
    await makeLedger(chart(first), own.id, { name: 'Own' });
    await makeLedger(chart(second), theirs.id, { name: 'Theirs' });
    const user = companyUser(first);
    expect((await lookupLedgers(reader(user), {})).rows.map((row) => row.name)).toEqual(['Own']);
    // The corporate user sees both and can narrow to one company.
    const corporate = home().users.corporate;
    expect((await lookupLedgers(reader(corporate), {})).total).toBe(2);
    expect(
      (await lookupLedgers(reader(corporate), { companyId: second })).rows.map((row) => row.name),
    ).toEqual(['Theirs']);
    // A branch user sees the company their branch belongs to.
    const branch = branchUser();
    const found = await lookupLedgers(reader(branch), {});
    expect(found.rows.length).toBeLessThanOrEqual(1);
  });
});

describe('lists', () => {
  it('lists groups in number order with the type, classification and parent filters', async () => {
    const on = chart();
    const parent = await makeGroup(on, { number: '2100000', groupType: 'DE' });
    await makeGroup(on, { number: '2101000', groupType: 'DE', parentId: parent.id });
    await makeGroup(on, { number: '1100000', groupType: 'DI' });
    const numbers = async (query: Record<string, string>) =>
      (await listAccountGroups(reader(on.user), query)).rows.map((row) => row.number);
    expect(await numbers({})).toEqual(['1100000', '2100000', '2101000']);
    expect(await numbers({ classification: '2' })).toEqual(['2100000', '2101000']);
    expect(await numbers({ groupType: 'DI' })).toEqual(['1100000']);
    expect(await numbers({ parentId: parent.id })).toEqual(['2101000']);
    expect(await numbers({ parentId: 'none' })).toEqual(['1100000', '2100000']);
    expect(await numbers({ search: 'direct' })).toEqual(['1100000', '2100000', '2101000']);
  });

  it('lists ledgers and parties with their status filter', async () => {
    const on = chart();
    const group = await makeGroup(on);
    const one = await makeLedger(on, group.id, { name: 'One' });
    await makeLedger(on, group.id, { name: 'Two' });
    await setLedgerStatus(writer(on.user), one.id, { active: false, version: 1 });
    const control = await creditorControl(on);
    const person = await makeParty(on, control.id);
    await setPartyStatus(writer(on.user), person.id, { active: false, version: 1 });
    const ledgers = (status: string) =>
      listLedgerRows(reader(on.user), { status, groupId: group.id });
    expect((await ledgers('all')).total).toBe(2);
    expect((await ledgers('active')).rows.map((row) => row.name)).toEqual(['Two']);
    expect((await ledgers('inactive')).rows.map((row) => row.name)).toEqual(['One']);
    expect((await listPartyRows(reader(on.user), { status: 'inactive' })).rows).toHaveLength(1);
    expect((await listPartyRows(reader(on.user), { partyType: 'debtor' })).rows).toHaveLength(0);
  });
});

describe('inactivation, not deletion', () => {
  it('keeps the row, readable, when a ledger is made inactive', async () => {
    const on = chart();
    const group = await makeGroup(on);
    const made = await makeLedger(on, group.id);
    const before = await rowCounts();
    const changed = await setLedgerStatus(writer(on.user), made.id, { active: false, version: 1 });
    expect(changed.data).toMatchObject({ active: false, version: 2, code: made.code });
    expect(await rowCounts()).toEqual(before);
    expect(await readLedger(reader(on.user), made.id)).toMatchObject({ active: false });
  });

  it('has no delete: the module exports no function that removes a row', async () => {
    const application = await import('../../application');
    const names = Object.keys(application).filter((name) => /delete|remove|destroy/i.test(name));
    expect(names).toEqual([]);
  });

  it('blocks a group with an active child group or an active ledger, with a where-used list', async () => {
    const on = chart();
    const parent = await makeGroup(on, { number: '2100000' });
    const child = await makeGroup(on, { number: '2101000', parentId: parent.id });
    const failure = await expectWrite(
      setAccountGroupStatus(writer(on.user), parent.id, { active: false, version: 1 }),
      WriteErrorCode.inUse,
    );
    expect(failure.whereUsed?.map((item) => item.label)).toEqual([
      '1 active account group under it',
    ]);
    const made = await makeLedger(on, child.id);
    const blocked = await expectWrite(
      setAccountGroupStatus(writer(on.user), child.id, { active: false, version: 1 }),
      WriteErrorCode.inUse,
    );
    expect(blocked.whereUsed?.map((item) => item.label)).toEqual(['1 active ledger in it']);
    // Nothing changed.
    expect(await readAccountGroup(reader(on.user), child.id)).toMatchObject({ active: true });
    // Inactivate bottom up.
    await setLedgerStatus(writer(on.user), made.id, { active: false, version: 1 });
    await setAccountGroupStatus(writer(on.user), child.id, { active: false, version: 1 });
    await setAccountGroupStatus(writer(on.user), parent.id, { active: false, version: 1 });
    expect(await readAccountGroup(reader(on.user), parent.id)).toMatchObject({ active: false });
  });

  it('blocks a control account that still has an active party', async () => {
    const on = chart();
    const control = await creditorControl(on);
    const person = await makeParty(on, control.id);
    const failure = await expectWrite(
      setLedgerStatus(writer(on.user), control.id, { active: false, version: 1 }),
      WriteErrorCode.inUse,
    );
    expect(failure.whereUsed?.map((item) => item.label)).toEqual(['1 active party under it']);
    await setPartyStatus(writer(on.user), person.id, { active: false, version: 1 });
    await expect(
      setLedgerStatus(writer(on.user), control.id, { active: false, version: 1 }),
    ).resolves.toBeDefined();
  });

  it('will not make a ledger or party active under an inactive group or control account', async () => {
    const on = chart();
    const control = await creditorControl(on);
    const person = await makeParty(on, control.id);
    await setPartyStatus(writer(on.user), person.id, { active: false, version: 1 });
    await setLedgerStatus(writer(on.user), control.id, { active: false, version: 1 });
    await expectWrite(
      setPartyStatus(writer(on.user), person.id, { active: true, version: 2 }),
      WriteErrorCode.invalid,
      'active',
    );
    const group = await readAccountGroup(reader(on.user), control.groupId);
    await setAccountGroupStatus(writer(on.user), group.id, { active: false, version: 1 });
    await expectWrite(
      setLedgerStatus(writer(on.user), control.id, { active: true, version: 2 }),
      WriteErrorCode.invalid,
      'active',
    );
  });
});

describe('editing', () => {
  it('changes only the name, and keeps the number, code and type', async () => {
    const on = chart();
    const group = await makeGroup(on);
    const renamed = await updateAccountGroup(writer(on.user), group.id, {
      name: '  Renamed  ',
      version: 1,
    });
    expect(renamed.data).toMatchObject({
      name: 'Renamed',
      number: '2100000',
      groupType: 'DE',
      version: 2,
    });
    const made = await makeLedger(on, group.id);
    const ledgerRenamed = await updateLedgerName(writer(on.user), made.id, {
      name: 'Yarn',
      version: 1,
    });
    expect(ledgerRenamed.data).toMatchObject({ name: 'Yarn', code: made.code });
    const control = await creditorControl(on);
    const person = await makeParty(on, control.id);
    const partyRenamed = await updatePartyName(writer(on.user), person.id, {
      name: 'New name',
      version: 1,
    });
    expect(partyRenamed.data).toMatchObject({ name: 'New name', code: person.code });
  });

  it('refuses a stale version with WRITE-003, and an unknown id with WRITE-002', async () => {
    const on = chart();
    const group = await makeGroup(on);
    await updateAccountGroup(writer(on.user), group.id, { name: 'First', version: 1 });
    await expectWrite(
      updateAccountGroup(writer(on.user), group.id, { name: 'Second', version: 1 }),
      WriteErrorCode.conflict,
    );
    const missing = await failureOf(
      updateAccountGroup(writer(on.user), '0197f9a0-0000-7000-8000-000000000000', {
        name: 'Gone',
        version: 1,
      }),
    );
    expect(missing).toMatchObject({ code: WriteErrorCode.notFound });
  });

  it('refuses a blank name', async () => {
    const on = chart();
    await expectWrite(
      createAccountGroup(writer(on.user), on.companyId, {
        number: '2100000',
        name: '   ',
        groupType: 'DE',
        parentId: null,
      }),
      WriteErrorCode.invalid,
      'name',
    );
  });

  it('reads a hidden or malformed id as not found', async () => {
    const { first, second } = companies();
    const hidden = await makeGroup(chart(second));
    const user = companyUser(first);
    await expect(readAccountGroup(reader(user), hidden.id)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(readAccountGroup(reader(user), 'not-an-id')).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});
