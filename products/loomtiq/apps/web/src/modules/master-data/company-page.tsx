import { useEffect, useState } from 'react';
import { useBlocker, useNavigate, useParams } from 'react-router';
import { AccessDenied, Button, translate } from '@loomtiq/ui/shell';
import { httpCompanyApi, CompanyForm, CompanyList } from '@loomtiq/org/ui';
import { useSession } from '../../session/session';
import { PageActions } from '../../shell/layout';

/** Route chunk. The company list and form load with this page, not with the shell entry. */
export default function CompanyPage() {
  const session = useSession();
  const navigate = useNavigate();
  const params = useParams();
  const setSessionDirty = session.setDirty;
  const leaf = params['*'] ?? '';
  const [api] = useState(() => httpCompanyApi());
  const [dirty, setDirty] = useState(false);
  const menu = session.menu;
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && currentLocation.pathname !== nextLocation.pathname,
  );

  useEffect(() => {
    setSessionDirty(dirty);
  }, [dirty, setSessionDirty]);

  useEffect(() => {
    return () => {
      setSessionDirty(false);
    };
  }, [setSessionDirty]);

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
  const blocked = blocker.state === 'blocked';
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
          api={api}
          code={creating ? null : leaf}
          canSave={canSave}
          canEdit={canEdit}
          onDirtyChange={setDirty}
          onCancel={() => void navigate('/master-data/organisation/companies')}
          onSaved={(record) => {
            void navigate(`/master-data/organisation/companies/${encodeURIComponent(record.code)}`);
          }}
          leaving={blocked}
          onLeavingStay={() => {
            if (blocker.state === 'blocked') {
              blocker.reset();
            }
          }}
          onLeavingLeave={() => {
            if (blocker.state === 'blocked') {
              blocker.proceed();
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
