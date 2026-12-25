import { itemMasterMessages } from '@loomtiq/contracts';
import { countingDatabase } from '@loomtiq/testing';
import { createItem } from '../../index';
import { previewItemImport, type ItemImporter } from '../../application/item-import-preview';
import { newItem } from './attribute-fixtures';
import { admin, branchUser, countItems, database, otherAdmin, reader, write } from './helpers';
import { csvBytes, csvUpload, importDefinitions, unitsByCodesOf } from './item-import-fixtures';

function importer(user = admin(), granted?: readonly string[]): ItemImporter {
  return {
    ...reader(user, granted),
    definitions: importDefinitions,
    unitsByCodes: unitsByCodesOf(),
  };
}

function csvFile(...lines: string[]) {
  return { payload: csvUpload, fileBytes: csvBytes(...lines) };
}

describe('item import preview', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1466 TC1 finds two valid rows ready and writes nothing', async () => {
    const preview = await previewItemImport(
      importer(),
      csvFile('A-1,One,KG,3,class_a,x', 'B-1,Two,KG,0,,'),
    );

    expect(preview).toEqual({
      rows: [
        { rowNumber: 2, code: 'A-1', name: 'One', outcome: 'ready', refusals: [] },
        { rowNumber: 3, code: 'B-1', name: 'Two', outcome: 'ready', refusals: [] },
      ],
      readyCount: 2,
      refusedCount: 0,
    });
    expect(await countItems(admin())).toBe(0);
  });

  it('#1466 TC2 TC3 lists every refused row with every column at fault', async () => {
    await createItem(write(), { ...newItem, code: 'TAKEN' });

    const preview = await previewItemImport(
      importer(),
      csvFile(
        'taken,One,KG,0,,',
        'B-1,Two,LTR,0,class_x,',
        'C-1,Three,KG,4,class_a,',
        'D-1,Four,KG,0,,',
        'd-1,Five,KG,0,,',
      ),
    );

    const columnsAtFault = preview.rows.map(({ rowNumber, refusals }) => [
      rowNumber,
      refusals.map(({ field }) => field),
    ]);
    expect(columnsAtFault).toEqual([
      [2, ['code']],
      [3, ['class', 'base_unit']],
      [4, ['attribute.attr_item', 'base_decimals']],
      [5, []],
      [6, ['code']],
    ]);
    expect(preview.rows[0]?.refusals).toEqual([
      {
        code: 'duplicate',
        field: 'code',
        message: itemMasterMessages.itemCodeTaken,
        value: 'taken',
      },
    ]);
    expect(preview.rows[1]?.refusals).toContainEqual({
      code: 'reference',
      field: 'base_unit',
      message: itemMasterMessages.unitNotFound,
      value: 'LTR',
    });
    expect(preview).toMatchObject({ readyCount: 1, refusedCount: 4 });
  });

  it("#1466 TC2 does not see another tenant's codes", async () => {
    await createItem(write(otherAdmin()), { ...newItem, code: 'A-1' });

    expect(await previewItemImport(importer(), csvFile('A-1,One,KG,0,,'))).toMatchObject({
      readyCount: 1,
    });
  });

  it('#1466 TC5 looks up all codes in one query and all units in one', async () => {
    const counting = countingDatabase(database.appUrl, 1);
    try {
      const statementsFor = async (rowCount: number) => {
        const unitCalls: string[][] = [];
        const lines = Array.from({ length: rowCount }, (_, index) => `A-${index},One,KG,0,,`);
        counting.reset();
        await previewItemImport(
          { ...importer(), db: counting.db, unitsByCodes: unitsByCodesOf(unitCalls) },
          csvFile(...lines),
        );
        expect(unitCalls).toEqual([['KG']]);
        return counting.statements();
      };
      const small = await statementsFor(1);

      expect(await statementsFor(500)).toBe(small);
    } finally {
      await counting.end();
    }
  });

  it('#1466 TC1 needs the right to save items, at corporate level', async () => {
    const file = csvFile('A-1,One,KG,0,,');

    await expect(
      previewItemImport(importer(admin(), ['master-data.item.view']), file),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(previewItemImport(importer(branchUser()), file)).rejects.toMatchObject({
      code: 'AUTH-005',
    });
  });
});
