import { AccessAdminPage } from './access-admin-page';

/** Route chunk. The list, AG Grid, and the form load with this page, not with the shell entry. */
export default function UsersPage() {
  return <AccessAdminPage kind="users" />;
}
