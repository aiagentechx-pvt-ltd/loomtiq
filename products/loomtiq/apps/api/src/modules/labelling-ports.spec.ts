import { describeHandlingUnits, readLocationsByIds } from '@loomtiq/inventory';
import { allocateBlock, NumberingError } from '@loomtiq/numbering';
import { companyIdOfBranch } from '@loomtiq/org';
import { PrintRefusedError } from '@loomtiq/print';
import { readDeclaredPackageSubjects } from '@loomtiq/purchasing';
import { WriteError } from '@loomtiq/write';
import { labellingPorts } from './labelling-ports';

vi.mock('@loomtiq/inventory', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory')>()),
  describeHandlingUnits: vi.fn(),
  readLocationsByIds: vi.fn(),
}));
vi.mock('@loomtiq/numbering', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/numbering')>()),
  allocateBlock: vi.fn(),
}));
vi.mock('@loomtiq/org', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/org')>()),
  companyIdOfBranch: vi.fn(),
}));
vi.mock('@loomtiq/purchasing', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/purchasing')>()),
  readDeclaredPackageSubjects: vi.fn(),
}));

const noItems = { lookupItems: () => Promise.resolve(new Map()) };
const SITE_NETWORK = '192.168.10.0/24';
const HOME_BRANCH = '01900000-0000-7000-8000-0000000000b1';
const OTHER_BRANCH = '01900000-0000-7000-8000-0000000000b2';
const UNIT_ID = '01900000-0000-7000-8000-0000000000a1';
const PLACE_ID = '01900000-0000-7000-8000-0000000000a2';
const PACKAGE_ID = '01900000-0000-7000-8000-0000000000a3';
const OTHER_UNIT_ID = '01900000-0000-7000-8000-0000000000a4';

describe('#920 labelling ports', () => {
  it('#920 allows no network when the setting is empty or left out', () => {
    expect(labellingPorts({}, noItems).allowedNetworks()).toEqual([]);
    expect(labellingPorts({ allowedNetworks: '' }, noItems).allowedNetworks()).toEqual([]);
  });

  it('#920 reads the listed networks', () => {
    const ports = labellingPorts({ allowedNetworks: `10.1.0.0/16,${SITE_NETWORK}` }, noItems);
    expect(ports.allowedNetworks()).toHaveLength(2);
  });

  it('#920 gives the apparel pack layouts and reprint reasons', () => {
    const ports = labellingPorts({}, noItems);
    expect(ports.labelTemplates().map((entry) => entry.kind)).toEqual(
      expect.arrayContaining(['unit_face', 'unit_end', 'pallet', 'bin']),
    );
    expect(ports.reprintReasons().map((reason) => reason.code)).toContain('label_missing');
    expect(ports.reprintReasonLabels?.get('label_missing')).toBe('Label is missing');
  });

  it('#920 uses the sender a test passes instead of opening a socket', () => {
    const sender = { send: () => Promise.resolve('sent' as const) };
    expect(labellingPorts({ sender }, noItems).sender).toBe(sender);
  });
});

describe('#920 the production sender', () => {
  const sender = labellingPorts({ allowedNetworks: SITE_NETWORK }, noItems).sender;

  it('#920 refuses the cloud metadata address before any connection', async () => {
    await expect(sender.send({ host: '169.254.169.254', port: 9100, zpl: '' })).rejects.toThrow(
      PrintRefusedError,
    );
  });

  it('#920 refuses a host outside the allowed networks', async () => {
    await expect(sender.send({ host: '10.9.9.9', port: 9100, zpl: '' })).rejects.toThrow(
      PrintRefusedError,
    );
  });

  it('#920 refuses every host when no network is allowed', async () => {
    const closed = labellingPorts({}, noItems).sender;
    await expect(closed.send({ host: '192.168.10.20', port: 9100, zpl: '' })).rejects.toThrow(
      PrintRefusedError,
    );
  });
});

describe('#920 label subjects', () => {
  const tx = {} as never;

  function givenSubjects(branchOfUnit: string) {
    vi.mocked(describeHandlingUnits).mockResolvedValue(
      new Map([
        [
          UNIT_ID,
          {
            id: UNIT_ID,
            code: 'CTN-0001',
            typeKey: 'carton',
            branchId: branchOfUnit,
            parentId: null,
            place: null,
            contents: [],
          },
        ],
      ]),
    );
    vi.mocked(readLocationsByIds).mockResolvedValue([
      {
        id: PLACE_ID,
        branchId: HOME_BRANCH,
        code: 'A1',
        name: 'Bin A1',
        type: 'bin',
        path: 'STO-A1/R1/A1',
      },
    ]);
    vi.mocked(readDeclaredPackageSubjects).mockResolvedValue([
      {
        id: PACKAGE_ID,
        branchId: HOME_BRANCH,
        packageCode: 'PKG-000001',
        typeKey: 'roll',
        label: 'R-1',
        lotCode: null,
        quantity: { value: '4', unit: 'MTR' },
        itemName: 'Cotton woven fabric',
      },
    ]);
  }

  const refs = [
    { kind: 'handling_unit', id: UNIT_ID },
    { kind: 'place', id: PLACE_ID },
    { kind: 'declared_package', id: PACKAGE_ID },
  ] as const;

  it('#920 gives a unit its code and type, a place its path and a package its code and type', async () => {
    givenSubjects(HOME_BRANCH);
    const found = await labellingPorts({}, noItems).labelSubjects(tx, HOME_BRANCH, refs);
    expect(found).toEqual([
      expect.objectContaining({
        kind: 'handling_unit',
        code: 'CTN-0001',
        handlingUnitTypeKey: 'carton',
      }),
      expect.objectContaining({ kind: 'place', code: 'STO-A1/R1/A1', handlingUnitTypeKey: null }),
      expect.objectContaining({
        kind: 'declared_package',
        code: 'PKG-000001',
        handlingUnitTypeKey: 'roll',
      }),
    ]);
  });

  it('#920 leaves out a subject of another branch', async () => {
    givenSubjects(OTHER_BRANCH);
    const found = await labellingPorts({}, noItems).labelSubjects(tx, HOME_BRANCH, refs);
    expect(found.map((subject) => subject.kind)).toEqual(['place', 'declared_package']);
  });

  it('#920 reads each owning module once for all its subjects', async () => {
    givenSubjects(HOME_BRANCH);
    vi.mocked(describeHandlingUnits).mockClear();
    await labellingPorts({}, noItems).labelSubjects(tx, HOME_BRANCH, [
      { kind: 'handling_unit', id: UNIT_ID },
      { kind: 'handling_unit', id: OTHER_UNIT_ID },
    ]);
    expect(describeHandlingUnits).toHaveBeenCalledTimes(1);
    expect(describeHandlingUnits).toHaveBeenCalledWith(tx, [UNIT_ID, OTHER_UNIT_ID]);
  });
});

describe('#920 new pallet codes', () => {
  const tx = {} as never;
  const COMPANY_ID = '01900000-0000-7000-8000-0000000000c1';

  it('#920 takes the codes from the company series named by the request', async () => {
    vi.mocked(companyIdOfBranch).mockResolvedValue(COMPANY_ID);
    vi.mocked(allocateBlock).mockResolvedValue([
      { sequence: 1, number: 'PAL-000001' },
      { sequence: 2, number: 'PAL-000002' },
    ]);
    const codes = await labellingPorts({}, noItems).issueCodes.issue(
      tx,
      { branchId: HOME_BRANCH, series: 'pallet' },
      2,
    );
    expect(codes).toEqual(['PAL-000001', 'PAL-000002']);
    expect(allocateBlock).toHaveBeenCalledWith(
      tx,
      { companyId: COMPANY_ID, documentType: 'pallet' },
      {},
      2,
    );
  });

  it('#920 refuses a company with no pallet series as a coded write error that names the type', async () => {
    vi.mocked(companyIdOfBranch).mockResolvedValue(COMPANY_ID);
    vi.mocked(allocateBlock).mockRejectedValue(
      new NumberingError('series_not_found', 'No number series exists for that key.'),
    );
    const issue = labellingPorts({}, noItems).issueCodes.issue(
      tx,
      { branchId: HOME_BRANCH, series: 'pallet' },
      1,
    );
    await expect(issue).rejects.toBeInstanceOf(WriteError);
    await expect(issue).rejects.toMatchObject({
      fields: [{ field: 'series', message: expect.stringContaining('(pallet)') }],
    });
  });

  it('#920 lets any other numbering failure through', async () => {
    vi.mocked(companyIdOfBranch).mockResolvedValue(COMPANY_ID);
    vi.mocked(allocateBlock).mockRejectedValue(new NumberingError('invalid_input', 'bad count'));
    await expect(
      labellingPorts({}, noItems).issueCodes.issue(
        tx,
        { branchId: HOME_BRANCH, series: 'pallet' },
        1,
      ),
    ).rejects.toMatchObject({ code: 'invalid_input' });
  });
});
