import { isDeepStrictEqual } from 'node:util';
import { Client } from 'pg';
import { useTestDatabase } from '@loomtiq/testing';
import type { RowOwnership } from '@loomtiq/tenancy';
import { policyOfHelper, readTenantPolicies } from './live-policies.sql-escape';

const database = useTestDatabase();

/** Rows of these tables belong to a branch. A new branch table is added here. */
const branchTables = [
  'gate.gate_visit',
  'gate.gate_visit_check',
  'gate.gate_visit_expected_receipt',
  'gate.gate_visit_photo',
  'inventory.balance',
  'inventory.location',
  'inventory.material_request',
  'inventory.material_request_line',
  'inventory.movement',
  'inventory.movement_line',
  'inventory.place_rule',
  'inventory.reservation',
  'inventory.stock_count',
  'inventory.stock_count_item',
  'inventory.stock_count_line',
  'inventory.stock_count_location',
  'inventory.stock_key',
  'labelling.print_job',
  'labelling.print_job_label',
  'labelling.print_job_outcome',
  'labelling.printer',
  'org.branch_setting',
  'purchasing.expected_receipt',
  'purchasing.expected_receipt_line',
  'purchasing.expected_receipt_unit',
  'purchasing.expected_receipt_unit_attribute',
  'purchasing.gate_pass',
  'purchasing.goods_receipt',
  'purchasing.goods_receipt_discrepancy',
  'purchasing.goods_receipt_discrepancy_photo',
  'purchasing.goods_receipt_line',
  'purchasing.goods_receipt_package_weight',
  'purchasing.goods_receipt_pallet',
  'purchasing.goods_receipt_pallet_closure',
  'purchasing.goods_receipt_received_unit',
  'purchasing.goods_receipt_received_unit_attribute',
  'purchasing.goods_receipt_unloading_event',
  'purchasing.goods_receipt_waiting_charge',
  'purchasing.purchase_order',
  'purchasing.purchase_order_line',
  'purchasing.supplier_waiting_terms',
  'quality.characteristic_result',
  'quality.defect_record',
  'quality.disposition',
  'quality.disposition_line',
  'quality.inspection',
  'quality.inspection_request',
  'quality.inspection_request_stock_key',
  'quality.inspection_unit',
  'quality.lot_result',
  'quality.receipt_result',
  'quality.result_measure',
  'quality.result_void',
  'quality.unit_result',
  'shipping.dispatch',
  'shipping.dispatch_line',
];

/** Rows of these tables belong to a company. */
const companyTables = [
  'numbering.number_series',
  'org.company_setting',
  'periods.fiscal_period',
  'periods.fiscal_year',
];

const ownerships = ['branch', 'company', 'tenant'] as const satisfies readonly RowOwnership[];

describe('tenant isolation policies after every migration', () => {
  let client: Client;

  beforeAll(async () => {
    client = new Client({ connectionString: database.adminUrl });
    await client.connect();
  });

  afterAll(async () => {
    await client.end();
  });

  it('#531 TC4 every table has exactly the policy that the helper gives its ownership', async () => {
    const helperPolicies = {
      branch: await policyOfHelper(client, 'branch'),
      company: await policyOfHelper(client, 'company'),
      tenant: await policyOfHelper(client, 'tenant'),
    };
    const tablesOf: Record<RowOwnership | 'other', string[]> = {
      branch: [],
      company: [],
      tenant: [],
      other: [],
    };

    for (const policy of await readTenantPolicies(client)) {
      const ownership = ownerships.find((candidate) =>
        isDeepStrictEqual({ ...helperPolicies[candidate], table: policy.table }, policy),
      );
      tablesOf[ownership ?? 'other'].push(policy.table);
    }

    expect(tablesOf.other).toEqual([]);
    expect(tablesOf.branch.sort()).toEqual([...branchTables].sort());
    expect(tablesOf.company.sort()).toEqual([...companyTables].sort());
    expect(tablesOf.tenant).not.toEqual([]);
  });
});
