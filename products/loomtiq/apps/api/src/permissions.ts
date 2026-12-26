import { permissions as accessPermissions } from '@loomtiq/access';
import { permissions as gatePermissions } from '@loomtiq/gate';
import { permissions as integrationPermissions } from '@loomtiq/integration';
import { permissions as inventoryPermissions } from '@loomtiq/inventory';
import { permissions as labellingPermissions } from '@loomtiq/labelling';
import { permissions as workforcePermissions } from '@loomtiq/workforce';
import { permissions as masterDataPermissions } from '@loomtiq/master-data';
import { permissions as productionPermissions } from '@loomtiq/production';
import { permissions as purchasingPermissions } from '@loomtiq/purchasing';
import { permissions as qualityPermissions } from '@loomtiq/quality';
import { permissions as referencePermissions } from '@loomtiq/reference';
import { permissions as shippingPermissions } from '@loomtiq/shipping';
import { permissions as supportPermissions } from '@loomtiq/support';
import { settingsPermissions } from './settings/permissions';

/** Every permission the api registers. The module-to-plan map must name each module in it. */
export const registeredPermissions = [
  ...masterDataPermissions,
  ...accessPermissions,
  ...workforcePermissions,
  ...supportPermissions,
  ...referencePermissions,
  ...settingsPermissions,
  ...inventoryPermissions,
  ...purchasingPermissions,
  ...qualityPermissions,
  ...productionPermissions,
  ...gatePermissions,
  ...shippingPermissions,
  ...labellingPermissions,
  ...integrationPermissions,
];
