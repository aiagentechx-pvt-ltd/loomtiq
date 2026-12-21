import { receivingFindingsSchema, type ReceivingFinding } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { readRequestFindings } from '../../application/read-request-findings';
import type { QualityReader } from '../../application/read-worklist';
import type { QualityPorts } from '../../application/ports';
import {
  branchOf,
  create,
  createSeries,
  database,
  home,
  ports,
  requestBody,
} from './request-fixtures';

const finding: ReceivingFinding = {
  packageCode: 'PKG-000001',
  packageLabel: 'LBL-1',
  kind: 'gross_weight',
  declared: { value: '25.000000', unit: 'KGM' },
  measured: { value: '26.000000', unit: 'KGM' },
  difference: { value: '1.000000', unit: 'KGM' },
  differencePercent: '4.0',
  tolerance: { overPercent: '2.0', underPercent: '2.0' },
  result: 'over',
  reason: { code: 'moisture', label: 'Moisture' },
};

describe('request receiving findings', () => {
  const clerk = () => home().users.corporate;

  function reader(receivingFindings?: QualityPorts['receivingFindings']): QualityReader {
    const user = clerk();
    return {
      db: database.app,
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      resolver: database.resolver,
      branchId: branchOf(home(), 0).id,
      ports: receivingFindings ? { ...ports, receivingFindings } : ports,
    };
  }

  async function addRequest(body: unknown) {
    const { data: created } = await create(clerk(), body);
    return created.requestId;
  }

  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
  });

  it('RCV-T11 TC1 reads the findings of the goods-receipt line exactly as the port gives them', async () => {
    const requestId = await addRequest(requestBody());
    const asked: unknown[] = [];
    const result = await readRequestFindings(
      reader(async (_tx, source) => {
        asked.push(source);
        return [finding];
      }),
      requestId,
    );
    expect(receivingFindingsSchema.parse(result)).toEqual({ rows: [finding] });
    expect(asked).toEqual([
      { module: 'purchasing', type: 'goods_receipt', id: 'GR-1', lineId: 'L-1' },
    ]);
  });

  it('RCV-T11 TC2 gives no rows and calls no port for a manual request or a host without the port', async () => {
    const manualId = await addRequest(
      requestBody({ source: 'manual', sourceDocument: null, kind: 'ad_hoc' }),
    );
    const lineId = await addRequest(
      requestBody({
        sourceDocument: { module: 'purchasing', type: 'goods_receipt', id: 'GR-2', lineId: 'L-2' },
        stockKeyId: uuidv7(),
      }),
    );
    let calls = 0;
    const counting = async () => {
      calls += 1;
      return [finding];
    };
    expect(await readRequestFindings(reader(counting), manualId)).toEqual({ rows: [] });
    expect(calls).toBe(0);
    expect(await readRequestFindings(reader(), lineId)).toEqual({ rows: [] });
  });

  it('RCV-T11 TC3 is not found for an unknown request and for one of another branch', async () => {
    const requestId = await addRequest(requestBody());
    await expect(readRequestFindings(reader(), uuidv7())).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    const otherBranch = { ...reader(), branchId: branchOf(home(), 1).id };
    await expect(readRequestFindings(otherBranch, requestId)).rejects.toMatchObject({
      code: 'WRITE-002',
    });
  });

  it('QUA-U4 TC6 reads the findings of a unit request by its source line', async () => {
    const stockKeys = [
      { stockKeyId: uuidv7(), handlingUnitCode: 'ROLL-1', quantity: { value: '60', unit: 'MTR' } },
      {
        stockKeyId: uuidv7(),
        handlingUnitCode: 'ROLL-2',
        quantity: { value: '60.5', unit: 'MTR' },
      },
    ];
    const requestId = await addRequest(requestBody({ stockKeyId: null, stockKeys }));
    const asked: unknown[] = [];
    const result = await readRequestFindings(
      reader(async (_tx, source) => {
        asked.push(source);
        return [finding];
      }),
      requestId,
    );
    expect(result).toEqual({ rows: [finding] });
    expect(asked).toEqual([
      { module: 'purchasing', type: 'goods_receipt', id: 'GR-1', lineId: 'L-1' },
    ]);
  });
});
