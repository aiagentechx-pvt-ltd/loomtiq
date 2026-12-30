import { isDeepStrictEqual } from 'node:util';
import { Client } from 'pg';
import { useTestDatabase } from '@loomtiq/testing';
import type { RowOwnership } from '@loomtiq/tenancy';
import { policyOfHelper, readPermissivePolicies } from './live-policies.sql-escape';

const database = useTestDatabase();

/** Rows of these tables belong to a branch. */
const branchTables = [
  'gate.gate_dock_door',
  'gate.gate_dock_slot',
  'gate.gate_dock_slot_expected_receipt',
  'gate.gate_stop',
  'gate.gate_stop_expected_receipt',
  'gate.gate_stop_photo',
  'gate.gate_visit',
  'gate.gate_visit_check',
  'gate.gate_visit_door',
  'gate.gate_visit_expected_receipt',
  'gate.gate_visit_photo',
  'inventory.balance',
  'inventory.location',
  'inventory.material_request',
  'inventory.material_request_line',
  'inventory.movement',
  'inventory.movement_line',
  'inventory.outbox_event',
  'inventory.place_rule',
  'inventory.reservation',
  'inventory.stock_count',
  'inventory.stock_count_item',
  'inventory.stock_count_line',
  'inventory.stock_count_location',
  'inventory.stock_key',
  'integration.connection',
  'integration.delivery',
  'integration.delivery_attempt',
  'integration.flow',
  'integration.intake_cursor',
  'integration.run',
  'integration.stock_check',
  'integration.stock_check_line',
  'integration.stock_snapshot',
  'integration.stock_snapshot_line',
  'integration.unit_mapping',
  'labelling.print_job',
  'labelling.print_job_label',
  'labelling.print_job_outcome',
  'labelling.printer',
  'org.branch_setting',
  'production.production_order',
  'production.production_order_deviation',
  'production.production_order_dispensing',
  'production.production_order_line',
  'production.production_order_output',
  'production.production_order_status_event',
  'purchasing.expected_receipt',
  'purchasing.expected_receipt_line',
  'purchasing.expected_receipt_line_closure',
  'purchasing.expected_receipt_line_progress',
  'purchasing.expected_receipt_unit',
  'purchasing.expected_receipt_unit_attribute',
  'purchasing.gate_pass',
  'purchasing.goods_receipt',
  'purchasing.goods_receipt_claim_replacement',
  'purchasing.goods_receipt_discrepancy',
  'purchasing.goods_receipt_discrepancy_photo',
  'purchasing.goods_receipt_line',
  'purchasing.goods_receipt_package_issue',
  'purchasing.goods_receipt_package_weight',
  'purchasing.goods_receipt_pallet',
  'purchasing.goods_receipt_pallet_closure',
  'purchasing.goods_receipt_received_unit',
  'purchasing.goods_receipt_received_unit_attribute',
  'purchasing.goods_receipt_unloading_event',
  'purchasing.goods_receipt_waiting_charge',
  'purchasing.purchase_order',
  'purchasing.purchase_order_line',
  'purchasing.supplier_claim',
  'purchasing.supplier_claim_entry',
  'purchasing.supplier_waiting_terms',
  'quality.characteristic_result',
  'quality.defect_record',
  'quality.disposition',
  'quality.disposition_line',
  'quality.inspection',
  'quality.inspection_request',
  'quality.inspection_request_stock_key',
  'quality.inspection_sample_unit',
  'quality.inspection_unit',
  'quality.lot_result',
  'quality.outbox_event',
  'quality.receipt_result',
  'quality.result_measure',
  'quality.result_void',
  'quality.supplier_period_event',
  'quality.supplier_period_stat',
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

/**
 * The policy of these tables checks only the tenant. Where one of them has a branch or company
 * column, such as `inventory.handling_unit` or `workforce.employee`, the module's own code checks it.
 */
const tenantTables = [
  'access.app_user',
  'access.branch_access_request',
  'access.browser_session',
  'access.password_issue',
  'access.push_device',
  'access.role',
  'access.role_permission',
  'access.scope_assignment',
  'access.user_preference',
  'audit.audit_entry',
  'entitlement.allocation',
  'entitlement.entitlement',
  'files.attachment',
  'inventory.attribute_value',
  'inventory.handling_unit',
  'inventory.item_copy',
  'inventory.item_variant_copy',
  'inventory.lot',
  'inventory.tracking_policy',
  'master_data.attribute_value',
  'master_data.item',
  'master_data.item_variant',
  'master_data.party',
  'org.branch',
  'org.company',
  'org.cost_centre',
  'org.cost_centre_mapping',
  'org.organisation',
  'org.unit',
  'org.unit_link',
  'production.recipe',
  'production.recipe_line',
  'production.recipe_output',
  'production.recipe_version',
  'reference.global_list',
  'reference.global_value',
  'reference.place',
  'reference.place_level',
  'reference.unit_conversion',
  'reference.unit_of_measure',
  'rules.rule_decision',
  'settings.setting_value',
  'support.ticket',
  'support.ticket_counter',
  'support.ticket_history',
  'workforce.access_request',
  'workforce.employee',
  'workforce.employment_event',
  'workforce.external_event_receipt',
  'workforce.separation',
  'write.command_receipt',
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

  it('#531 TC4 every table has the policy of its declared ownership and no other that lets rows through', async () => {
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

    for (const policy of await readPermissivePolicies(client)) {
      const ownership = ownerships.find((candidate) =>
        isDeepStrictEqual({ ...helperPolicies[candidate], table: policy.table }, policy),
      );
      tablesOf[ownership ?? 'other'].push(policy.table);
    }

    expect(tablesOf.other).toEqual([]);
    expect(tablesOf.branch.sort()).toEqual([...branchTables].sort());
    expect(tablesOf.company.sort()).toEqual([...companyTables].sort());
    expect(tablesOf.tenant.sort()).toEqual([...tenantTables].sort());
  });
});
