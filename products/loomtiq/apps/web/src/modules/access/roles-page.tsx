import { AccessAdminPage } from './access-admin-page';

/** Route chunk. The list, AG Grid, and the form load with this page, not with the shell entry. */
export default function RolesPage() {
  return <AccessAdminPage kind="roles" />;
}
