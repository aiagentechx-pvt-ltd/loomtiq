import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import type { BranchCompanyOption } from '@loomtiq/contracts';
import { AccessDenied, Button, translate } from '@loomtiq/ui/shell';
import { BranchForm, BranchList, httpBranchApi } from '@loomtiq/org/ui';
import { useSession } from '../../session/session';
import { PageActions } from '../../shell/layout';
import { useFormLeaving } from './use-form-leaving';

/** Route chunk. The branch list and form load with this page, not with the shell entry. */
export default function BranchPage() {
  const session = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams();
  const leaf = params['*'] ?? '';
  const [api] = useState(() => httpBranchApi());
  const [options, setOptions] = useState<readonly BranchCompanyOption[]>([]);
  const [pickedCompany, setPickedCompany] = useState<string | null>(null);
  const menu = session.menu;
  const formLeaving = useFormLeaving(leaf.length > 0);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve(api.companyOptions())
      .then((rows) => {
        if (!cancelled) {
          setOptions(rows);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setOptions([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  if (!menu) {
    return <AccessDenied code="AUTH-005" />;
  }

  const level = menu.assignment?.level;
  const fixedCompany =
    level === 'company' && menu.assignment?.level === 'company' ? menu.assignment.companyId : null;
  const companyId = fixedCompany ?? pickedCompany;
  // The server lists a unit user's branches and ignores a company, so a unit user picks none.
  const requireCompany = level !== 'branch' && level !== 'unit';
  const holds = (action: string) =>
    level === 'corporate' &&
    menu.menus.some(
      (grant) =>
        grant.module === 'master-data' && grant.menu === 'branch' && grant.actions.includes(action),
    );
  const canSave = holds('save');
  const canEdit = holds('edit');
  const creating = leaf === 'new';
  const editing = leaf.length > 0 && !creating;
  const notice = noticeOf(location.state);

  function openPage(path: string, nextNotice?: string) {
    void navigate(path, nextNotice ? { state: { notice: nextNotice } } : undefined);
  }

  return (
    <>
      {!creating && !editing && canSave ? (
        <PageActions>
          <Button
            primary
            disabled={requireCompany && !companyId}
            onClick={() => openPage('/master-data/organisation/branches/new')}
          >
            {translate('branch.new')}
          </Button>
        </PageActions>
      ) : null}
      {creating || editing ? (
        <BranchForm
          // Another record starts with a new form, also after Back and Discard.
          key={leaf}
          api={api}
          code={creating ? null : leaf}
          canSave={canSave}
          canEdit={canEdit}
          defaultCompanyId={companyId}
          companyOptions={options}
          {...formLeaving}
          onCancel={() => openPage('/master-data/organisation/branches')}
          onSaved={(record) => {
            // The question can be open: it was answered with Save, or a link was pressed meanwhile.
            if (formLeaving.leaving) {
              formLeaving.onLeavingLeave();
            } else {
              openPage(`/master-data/organisation/branches/${encodeURIComponent(record.code)}`);
            }
          }}
          onMoved={(branchName, newCompanyName) => {
            openPage(
              '/master-data/organisation/branches',
              translate('branch.move.done', { branch: branchName, newCompany: newCompanyName }),
            );
          }}
        />
      ) : (
        <BranchList
          api={api}
          canSave={canSave}
          canEdit={canEdit}
          requireCompany={requireCompany}
          companyId={companyId}
          companyOptions={options}
          notice={notice}
          onCompanyChange={(next) => {
            setPickedCompany(next);
          }}
          onCreate={() => openPage('/master-data/organisation/branches/new')}
          onEdit={(code) =>
            openPage(`/master-data/organisation/branches/${encodeURIComponent(code)}`)
          }
        />
      )}
    </>
  );
}

function noticeOf(state: unknown): string | null {
  if (
    typeof state === 'object' &&
    state !== null &&
    'notice' in state &&
    typeof state.notice === 'string'
  ) {
    return state.notice;
  }
  return null;
}
