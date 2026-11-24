import { permissions as accessPermissions } from '@loomtiq/access';
import { permissions as financeCorePermissions } from '@loomtiq/finance-core';
import { permissions as workforcePermissions } from '@loomtiq/workforce';
import { permissions as masterDataPermissions } from '@loomtiq/master-data';
import { permissions as referencePermissions } from '@loomtiq/reference';
import { permissions as supportPermissions } from '@loomtiq/support';
import { settingsPermissions } from './settings/permissions';

/** Every permission the api registers. The module-to-plan map must name each module in it. */
export const registeredPermissions = [
  ...masterDataPermissions,
  ...accessPermissions,
  ...workforcePermissions,
  ...supportPermissions,
  ...referencePermissions,
  ...financeCorePermissions,
  ...settingsPermissions,
];
