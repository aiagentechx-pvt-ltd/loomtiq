import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { AccessDenied, Button, translate } from '@loomtiq/ui/shell';
import { httpCompanyApi, CompanyForm, CompanyList } from '@loomtiq/org/ui';
import { useSession } from '../../session/session';
import { PageActions } from '../../shell/layout';
import { useFormLeaving } from './use-form-leaving';

/** Route chunk. The company list and form load with this page, not with the shell entry. */
export default function CompanyPage() {
  const session = useSession();
  const navigate = useNavigate();
  const params = useParams();
  const leaf = params['*'] ?? '';
  const [api] = useState(() => httpCompanyApi());
  const menu = session.menu;
  const formLeaving = useFormLeaving(leaf.length > 0);

  if (!menu || menu.assignment?.level === 'branch' || menu.assignment?.level === 'unit') {
    return <AccessDenied code="AUTH-005" />;
  }

  const holds = (action: string) =>
    menu.assignment?.level === 'corporate' &&
    menu.menus.some(
      (grant) =>
        grant.module === 'master-data' &&
        grant.menu === 'company' &&
        grant.actions.includes(action),
    );
  const canSave = holds('save');
  const canEdit = holds('edit');
  const creating = leaf === 'new';
  const editing = leaf.length > 0 && !creating;

  return (
    <>
      {!creating && !editing && canSave ? (
        <PageActions>
          <Button primary onClick={() => void navigate('/master-data/organisation/companies/new')}>
            {translate('company.new')}
          </Button>
        </PageActions>
      ) : null}
      {creating || editing ? (
        <CompanyForm
          // Another record starts with a new form, also after Back and Discard.
          key={leaf}
          api={api}
          code={creating ? null : leaf}
          canSave={canSave}
          canEdit={canEdit}
          {...formLeaving}
          onCancel={() => void navigate('/master-data/organisation/companies')}
          onSaved={(record) => {
            // The question can be open: it was answered with Save, or a link was pressed meanwhile.
            if (formLeaving.leaving) {
              formLeaving.onLeavingLeave();
            } else {
              void navigate(
                `/master-data/organisation/companies/${encodeURIComponent(record.code)}`,
              );
            }
          }}
        />
      ) : (
        <CompanyList
          api={api}
          canSave={canSave}
          canEdit={canEdit}
          organisationName={menu.organisationName ?? ''}
          onCreate={() => void navigate('/master-data/organisation/companies/new')}
          onEdit={(code) =>
            void navigate(`/master-data/organisation/companies/${encodeURIComponent(code)}`)
          }
        />
      )}
    </>
  );
}
