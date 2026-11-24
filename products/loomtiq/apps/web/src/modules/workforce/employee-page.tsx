import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import type { EmployeeOptions } from '@loomtiq/contracts';
import { AccessDenied, Button, translate } from '@loomtiq/ui/shell';
import { EmployeeDrawer, EmployeeList, httpEmployeeApi } from '@loomtiq/workforce/ui';
import { useSession } from '../../session/session';
import type { MenuResponse } from '../../session/menu';
import { PageActions } from '../../shell/layout';

const NO_OPTIONS: EmployeeOptions = { companies: [], branches: [] };

function granted(menu: MenuResponse, name: string, screen: string, action: string): boolean {
  return menu.menus.some(
    (grant) => grant.module === name && grant.menu === screen && grant.actions.includes(action),
  );
}

/** Route chunk. The employee list and drawer load with this page, not with the shell entry. */
export default function EmployeePage() {
  const session = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams();
  const setSessionDirty = session.setDirty;
  const leaf = params['*'] ?? '';
  const [api] = useState(() => httpEmployeeApi());
  const [options, setOptions] = useState<EmployeeOptions>(NO_OPTIONS);
  const [reload, setReload] = useState(0);
  const menu = session.menu;

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve(api.options())
      .then((next) => {
        if (!cancelled) {
          setOptions(next);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setOptions(NO_OPTIONS);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  useEffect(() => {
    return () => {
      setSessionDirty(false);
    };
  }, [setSessionDirty]);

  if (!menu) {
    return <AccessDenied code="AUTH-005" />;
  }

  const can = {
    save: granted(menu, 'workforce', 'employee', 'save'),
    edit: granted(menu, 'workforce', 'employee', 'edit'),
    status: granted(menu, 'workforce', 'employee-status', 'edit'),
    separationView: granted(menu, 'workforce', 'separation', 'view'),
    separationSave: granted(menu, 'workforce', 'separation', 'save'),
    separationApprove: granted(menu, 'workforce', 'separation', 'approve'),
  };
  const creating = leaf === 'new';
  const open = leaf.length > 0;
  const notice = noticeOf(location.state);

  function back() {
    setSessionDirty(false);
    void navigate('/workforce/employees');
  }

  return (
    <>
      {can.save && !open ? (
        <PageActions>
          <Button
            primary
            onClick={() => {
              void navigate('/workforce/employees/new');
            }}
          >
            {translate('workforce.employee.new')}
          </Button>
        </PageActions>
      ) : null}
      <EmployeeList
        api={api}
        options={options}
        can={{
          create: can.save,
          edit: can.edit,
          status: can.status,
          separationView: can.separationView || can.separationSave,
        }}
        notice={notice}
        reloadToken={reload}
        onCreate={() => {
          void navigate('/workforce/employees/new');
        }}
        onOpen={(code) => {
          void navigate(`/workforce/employees/${encodeURIComponent(code)}`);
        }}
      />
      {open ? (
        <EmployeeDrawer
          key={creating ? 'new' : leaf}
          api={api}
          code={creating ? null : decodeURIComponent(leaf)}
          options={options}
          can={can}
          onDirtyChange={setSessionDirty}
          onChanged={() => {
            setReload((value) => value + 1);
          }}
          onClose={back}
        />
      ) : null}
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
