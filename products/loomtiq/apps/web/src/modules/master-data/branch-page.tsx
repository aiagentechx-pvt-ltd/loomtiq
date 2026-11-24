import { useEffect, useRef, useState } from 'react';
import { useBlocker, useLocation, useNavigate, useParams } from 'react-router';
import type { BranchCompanyOption } from '@loomtiq/contracts';
import { AccessDenied, Button, translate } from '@loomtiq/ui/shell';
import { BranchForm, BranchList, httpBranchApi } from '@loomtiq/org/ui';
import { useSession } from '../../session/session';
import { PageActions } from '../../shell/layout';

/** Route chunk. The branch list and form load with this page, not with the shell entry. */
export default function BranchPage() {
  const session = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams();
  const setSessionDirty = session.setDirty;
  const leaf = params['*'] ?? '';
  const [api] = useState(() => httpBranchApi());
  const [dirty, setDirty] = useState(false);
  const [options, setOptions] = useState<readonly BranchCompanyOption[]>([]);
  const [pickedCompany, setPickedCompany] = useState<string | null>(null);
  const skipGuard = useRef(false);
  const menu = session.menu;
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !skipGuard.current && dirty && currentLocation.pathname !== nextLocation.pathname,
  );

  useEffect(() => {
    setSessionDirty(dirty);
  }, [dirty, setSessionDirty]);

  useEffect(() => {
    return () => {
      setSessionDirty(false);
    };
  }, [setSessionDirty]);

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
  const blocked = blocker.state === 'blocked';
  const creating = leaf === 'new';
  const editing = leaf.length > 0 && !creating;
  const notice = noticeOf(location.state);

  function leave(path: string, nextNotice?: string) {
    skipGuard.current = true;
    setDirty(false);
    void navigate(path, nextNotice ? { state: { notice: nextNotice } } : undefined);
  }

  return (
    <>
      {!creating && !editing && canSave ? (
        <PageActions>
          <Button
            primary
            disabled={requireCompany && !companyId}
            onClick={() => leave('/master-data/organisation/branches/new')}
          >
            {translate('branch.new')}
          </Button>
        </PageActions>
      ) : null}
      {creating || editing ? (
        <BranchForm
          api={api}
          code={creating ? null : leaf}
          canSave={canSave}
          canEdit={canEdit}
          defaultCompanyId={companyId}
          companyOptions={options}
          onDirtyChange={setDirty}
          onCancel={() => leave('/master-data/organisation/branches')}
          onSaved={(record) => {
            leave(`/master-data/organisation/branches/${encodeURIComponent(record.code)}`);
          }}
          onMoved={(branchName, newCompanyName) => {
            leave(
              '/master-data/organisation/branches',
              translate('branch.move.done', { branch: branchName, newCompany: newCompanyName }),
            );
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
          onCreate={() => leave('/master-data/organisation/branches/new')}
          onEdit={(code) => leave(`/master-data/organisation/branches/${encodeURIComponent(code)}`)}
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
