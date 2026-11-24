import { Checkbox } from '@loomtiq/ui/form';
import { translate, type MessageKey } from '@loomtiq/ui/shell';
import {
  MATRIX_ACTIONS,
  screenIsVisible,
  type MatrixAction,
  type MatrixCell,
  type MatrixModule,
  type MatrixScreen,
} from './matrix';

const ACTION_KEYS: Record<MatrixAction, MessageKey> = {
  save: 'access.matrix.action.save',
  view: 'access.matrix.action.view',
  edit: 'access.matrix.action.edit',
  cancel: 'access.matrix.action.cancel',
  approve: 'access.matrix.action.approve',
  print: 'access.matrix.action.print',
  export: 'access.matrix.action.export',
};

const GROUP_KEYS = {
  master: 'access.matrix.group.master',
  transaction: 'access.matrix.group.transaction',
  report: 'access.matrix.group.report',
  setup: 'access.matrix.group.setup',
} as const satisfies Record<string, MessageKey>;

export function actionLabel(action: MatrixAction): string {
  return translate(ACTION_KEYS[action]);
}

export interface RoleMatrixProps {
  module: MatrixModule;
  /** Keys ticked on screen. */
  keys: ReadonlySet<string>;
  /** Keys whose box differs from the saved role. */
  changed: ReadonlySet<string>;
  readOnly: boolean;
  onToggle: (key: string, on: boolean) => void;
}

/** One module's screens, grouped Master, Transaction, Reports, Setup, with a box per action. */
export function RoleMatrix({ module, keys, changed, readOnly, onToggle }: RoleMatrixProps) {
  return (
    <table aria-label={module.label} className="lq-matrix">
      <thead>
        <tr>
          <th scope="col">{translate('access.matrix.screen')}</th>
          {MATRIX_ACTIONS.map((action) => (
            <th key={action} scope="col" className="lq-matrix-cell">
              {actionLabel(action)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {module.groups.map((entry) => (
          <GroupRows
            key={entry.group}
            heading={translate(GROUP_KEYS[entry.group])}
            screens={entry.screens}
            keys={keys}
            changed={changed}
            readOnly={readOnly}
            onToggle={onToggle}
          />
        ))}
      </tbody>
    </table>
  );
}

function GroupRows({
  heading,
  screens,
  keys,
  changed,
  readOnly,
  onToggle,
}: {
  heading: string;
  screens: readonly MatrixScreen[];
  keys: ReadonlySet<string>;
  changed: ReadonlySet<string>;
  readOnly: boolean;
  onToggle: (key: string, on: boolean) => void;
}) {
  return (
    <>
      <tr>
        <th scope="rowgroup" colSpan={MATRIX_ACTIONS.length + 1} className="lq-matrix-group">
          {heading}
        </th>
      </tr>
      {screens.map((row) => (
        <tr key={`${row.module}.${row.menu}`}>
          <th scope="row" className="lq-matrix-row">
            {row.label}
            {screenIsVisible(row, keys) ? null : (
              <small className="lq-matrix-note">{translate('access.matrix.hiddenRow')}</small>
            )}
          </th>
          {MATRIX_ACTIONS.map((action) => (
            <Cell
              key={action}
              cell={row.cells[action]}
              screen={row.label}
              action={action}
              ticked={(cell) => keys.has(cell)}
              changed={changed}
              readOnly={readOnly}
              onToggle={onToggle}
            />
          ))}
        </tr>
      ))}
    </>
  );
}

function Cell({
  cell,
  screen,
  action,
  ticked,
  changed,
  readOnly,
  onToggle,
}: {
  cell: MatrixCell;
  screen: string;
  action: MatrixAction;
  ticked: (key: string) => boolean;
  changed: ReadonlySet<string>;
  readOnly: boolean;
  onToggle: (key: string, on: boolean) => void;
}) {
  if (cell.kind !== 'key') {
    const label =
      cell.kind === 'not-apply'
        ? translate('access.matrix.cell.notApply')
        : translate('access.matrix.cell.notOffered');
    return (
      <td className="lq-matrix-cell">
        <span role="img" aria-label={`${screen}, ${actionLabel(action)}: ${label}`}>
          –
        </span>
      </td>
    );
  }
  const isChanged = changed.has(cell.key);
  const name = `${screen}, ${actionLabel(action)}${
    isChanged ? `, ${translate('access.matrix.cell.changed')}` : ''
  }`;
  return (
    <td className="lq-matrix-cell" data-changed={isChanged || undefined}>
      <Checkbox
        aria-label={name}
        checked={ticked(cell.key)}
        disabled={readOnly}
        onChange={(on) => {
          onToggle(cell.key, on);
        }}
      />
    </td>
  );
}
