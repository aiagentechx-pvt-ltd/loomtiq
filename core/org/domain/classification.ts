export type MdmOwnership = 'branch' | 'company' | 'tenant';

export interface PresentMdmTable {
  readonly status: 'present';
  readonly schema: 'org';
  readonly table:
    | 'organisation'
    | 'company'
    | 'branch'
    | 'company_setting'
    | 'branch_setting'
    | 'unit'
    | 'unit_link'
    | 'cost_centre'
    | 'cost_centre_mapping';
  readonly ownership: MdmOwnership;
  /**
   * The branch's company is stored on this row. Other tables do not copy it.
   * The column is membership, not the company-owned class.
   */
  readonly companyMembership?: boolean;
  readonly summary: string;
}

export interface PlannedMdmTable {
  readonly status: 'planned';
  readonly name: string;
  readonly ownership: MdmOwnership;
  readonly summary: string;
}

/**
 * Ownership of MDM tables. Present rows are the org schema. Planned rows
 * are not created here.
 * Company-owned means `company_id` and no `branch_id`. Branch-owned means `branch_id`
 * and no company column. Organisation-level (Corporate shared) means `tenant_id`
 * only. Every company belongs to the one organisation of its tenant.
 */
export const mdmTableClassification: readonly (PresentMdmTable | PlannedMdmTable)[] = [
  {
    status: 'present',
    schema: 'org',
    table: 'organisation',
    ownership: 'tenant',
    summary:
      'Client organisation (Corporate). One row per tenant. Code and name are stored as entered and are unique in the installation without regard to case. Every company in the tenant belongs to it. There is no second organisation id on org.company.',
  },
  {
    status: 'present',
    schema: 'org',
    table: 'company',
    ownership: 'tenant',
    summary:
      'Company master and scope root. It belongs to the tenant organisation. Tenant RLS so the resolver can read it before company ids exist. It does not store a second company_id or organisation_id.',
  },
  {
    status: 'present',
    schema: 'org',
    table: 'branch',
    ownership: 'tenant',
    companyMembership: true,
    summary:
      'Branch master and scope root. org.branch.company_id is the only branch-to-company link. Tenant RLS so the resolver can read that link before branch ids exist.',
  },
  {
    status: 'present',
    schema: 'org',
    table: 'company_setting',
    ownership: 'company',
    summary:
      'Company-owned setting. company_id, no branch_id. Code and name only until company settings are listed.',
  },
  {
    status: 'present',
    schema: 'org',
    table: 'branch_setting',
    ownership: 'branch',
    summary:
      'Branch-owned setting. branch_id, no company column. A branch move does not rewrite this row.',
  },
  {
    status: 'present',
    schema: 'org',
    table: 'unit',
    ownership: 'tenant',
    summary:
      'Hierarchy node (ADR-0017): company, division, region zone, region, zone or branch. Company and branch units share the id of their own row and keep code and name there. Tenant RLS, like the company and branch rows they stand for. A cost centre is not a unit.',
  },
  {
    status: 'present',
    schema: 'org',
    table: 'unit_link',
    ownership: 'tenant',
    summary:
      'A unit parent for a half-open date range. One parent per child on any date, and the parent is exactly one level above. A move ends the old link and starts the new one on the effective date.',
  },
  {
    status: 'present',
    schema: 'org',
    table: 'cost_centre',
    ownership: 'tenant',
    summary:
      'Cost centre master: a reporting dimension, not a hierarchy level. Code is unique per tenant ignoring case. Mapped to org units through cost_centre_mapping.',
  },
  {
    status: 'present',
    schema: 'org',
    table: 'cost_centre_mapping',
    ownership: 'tenant',
    summary:
      'A cost centre mapped to a unit of any level for a half-open date range. The same pair cannot overlap itself.',
  },
  {
    status: 'planned',
    name: 'warehouse',
    ownership: 'company',
    summary: 'Company-owned. Linked to the branches it serves.',
  },
  {
    status: 'planned',
    name: 'storage zone',
    ownership: 'company',
    summary: 'Company-owned.',
  },
  {
    status: 'planned',
    name: 'rack',
    ownership: 'company',
    summary: 'Company-owned.',
  },
  {
    status: 'planned',
    name: 'bin',
    ownership: 'company',
    summary: 'Company-owned.',
  },
  {
    status: 'planned',
    name: 'department',
    ownership: 'branch',
    summary: 'Branch-owned when the hierarchy levels are added. branch_id, no company column.',
  },
  {
    status: 'planned',
    name: 'section',
    ownership: 'branch',
    summary: 'Branch-owned when the hierarchy levels are added. branch_id, no company column.',
  },
  {
    status: 'planned',
    name: 'floor',
    ownership: 'branch',
    summary: 'Branch-owned. The shell treats floors as branch screens.',
  },
  {
    status: 'planned',
    name: 'line',
    ownership: 'branch',
    summary: 'Branch-owned. The shell treats lines as branch screens.',
  },
  {
    status: 'planned',
    name: 'store',
    ownership: 'branch',
    summary: 'Branch-owned branch store. The shell treats stores as branch screens.',
  },
  {
    status: 'planned',
    name: 'process-type mapping',
    ownership: 'branch',
    summary: 'Branch-owned link copied by Copy branch. branch_id, no company column.',
  },
  {
    status: 'planned',
    name: 'store link',
    ownership: 'branch',
    summary: 'Branch-owned link copied by Copy branch. branch_id, no company column.',
  },
  {
    status: 'planned',
    name: 'shift mapping',
    ownership: 'branch',
    summary: 'Branch-owned link copied by Copy branch. branch_id, no company column.',
  },
  {
    status: 'planned',
    name: 'uom',
    ownership: 'tenant',
    summary:
      'Organisation-level shared master. Tenant-wide, owned with the client organisation. A restriction that blocks new use is not built. The table is not created here.',
  },
  {
    status: 'planned',
    name: 'material',
    ownership: 'tenant',
    summary: 'Organisation-level shared master. The table is not created here.',
  },
  {
    status: 'planned',
    name: 'grade',
    ownership: 'tenant',
    summary: 'Organisation-level shared master. The table is not created here.',
  },
  {
    status: 'planned',
    name: 'reason',
    ownership: 'tenant',
    summary: 'Organisation-level shared master. The table is not created here.',
  },
  {
    status: 'planned',
    name: 'activity',
    ownership: 'tenant',
    summary: 'Organisation-level shared master. The table is not created here.',
  },
  {
    status: 'planned',
    name: 'customer',
    ownership: 'tenant',
    summary: 'Organisation-level shared master. The table is not created here.',
  },
  {
    status: 'planned',
    name: 'dealer',
    ownership: 'tenant',
    summary: 'Organisation-level shared master. The table is not created here.',
  },
  {
    status: 'planned',
    name: 'supplier',
    ownership: 'tenant',
    summary: 'Organisation-level shared master. The table is not created here.',
  },
  {
    status: 'planned',
    name: 'item',
    ownership: 'tenant',
    summary: 'Organisation-level shared item catalogue. The table is not created here.',
  },
];
