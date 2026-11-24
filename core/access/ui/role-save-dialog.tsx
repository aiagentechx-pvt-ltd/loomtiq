import { ReviewDialog } from '@loomtiq/ui/form';
import { translate, type MessageKey } from '@loomtiq/ui/shell';
import type { RolePeopleData } from '@loomtiq/contracts';
import type { GrantDiff, MatrixAction, ScreenChange } from './matrix';
import { initialsOf } from './initials';

const VERBS = {
  save: 'access.matrix.verb.save',
  view: 'access.matrix.verb.view',
  edit: 'access.matrix.verb.edit',
  cancel: 'access.matrix.verb.cancel',
  approve: 'access.matrix.verb.approve',
  print: 'access.matrix.verb.print',
  export: 'access.matrix.verb.export',
} as const satisfies Record<MatrixAction, MessageKey>;

/** "save", "save and edit", "save, edit and print", all from the message catalogue. */
function names(actions: readonly MatrixAction[]): string {
  const words = actions.map((action) => translate(VERBS[action]));
  const [first, second] = words;
  if (first === undefined || second === undefined) {
    return first ?? '';
  }
  if (words.length === 2) {
    return translate('access.matrix.join.two', { first, second });
  }
  return translate('access.matrix.join.many', {
    head: words.slice(0, -1).join(translate('access.matrix.join.sep')),
    last: words[words.length - 1] ?? '',
  });
}

/** "Adds approve or reject", "Removes print", or both in one line. */
export function describeChange(change: ScreenChange): string {
  const adds =
    change.added.length > 0
      ? translate('access.matrix.confirm.adds', { actions: names(change.added) })
      : '';
  const removes =
    change.removed.length > 0
      ? translate('access.matrix.confirm.removes', { actions: names(change.removed) })
      : '';
  if (adds && removes) {
    return translate('access.matrix.confirm.both', { adds, removes });
  }
  return adds || removes;
}

export function personLabel(person: RolePeopleData['people'][number]): string {
  return translate('access.matrix.confirm.person', {
    name: person.displayName,
    code: person.employeeCode,
  });
}

export interface RoleSaveDialogProps {
  open: boolean;
  roleName: string;
  diff: GrantDiff;
  /** Null while the count is still loading. */
  people: RolePeopleData | null;
  /** The list of people was refused or could not be loaded. Only a count is shown. */
  restricted?: boolean;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Lists each change, who it reaches, and how it is audited, before a role is saved. */
export function RoleSaveDialog({
  open,
  roleName,
  diff,
  people,
  restricted = false,
  busy,
  onConfirm,
  onCancel,
}: RoleSaveDialogProps) {
  const count = people?.total ?? 0;
  const title =
    diff.count === 1
      ? translate('access.matrix.confirm.titleOne', { role: roleName })
      : translate('access.matrix.confirm.title', { count: String(diff.count), role: roleName });
  const confirmLabel =
    count === 0
      ? translate('access.matrix.confirm.saveNone')
      : count === 1
        ? translate('access.matrix.confirm.saveOne')
        : translate('access.matrix.confirm.save', { count: String(count) });
  const more = people ? people.total - people.people.length : 0;
  return (
    <ReviewDialog
      open={open}
      title={title}
      cancelLabel={translate('access.matrix.confirm.keep')}
      confirmLabel={confirmLabel}
      busy={busy}
      confirmDisabled={people === null}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      {people ? (
        <p>
          {count === 0
            ? translate('access.matrix.confirm.bodyNone')
            : count === 1
              ? translate('access.matrix.confirm.bodyOne')
              : translate('access.matrix.confirm.body', { count: String(count) })}
        </p>
      ) : (
        <p role="status">{translate('access.matrix.confirm.peopleLoading')}</p>
      )}
      <ul aria-label={title} className="lq-change-list">
        {diff.screens.map((change) => (
          <li key={`${change.module}.${change.menu}`}>
            <strong>{change.label}</strong>: {describeChange(change)}
          </li>
        ))}
      </ul>
      {restricted ? (
        <p className="lq-section-note">{translate('access.matrix.confirm.restricted')}</p>
      ) : null}
      {people && people.people.length > 0 ? (
        <section aria-label={translate('access.matrix.confirm.people')} className="lq-people">
          <h3>{translate('access.matrix.confirm.people')}</h3>
          <ul className="lq-chip-list">
            {people.people.map((person) => (
              <li key={person.id} className="lq-person-chip">
                <span className="lq-avatar" data-size="small" aria-hidden="true">
                  {initialsOf(person.displayName)}
                </span>
                <span>{personLabel(person)}</span>
              </li>
            ))}
            {more > 0 ? (
              <li className="lq-section-note">
                {translate('access.matrix.confirm.more', { count: String(more) })}
              </li>
            ) : null}
          </ul>
        </section>
      ) : null}
      <p className="lq-section-note">{translate('access.matrix.confirm.audit')}</p>
    </ReviewDialog>
  );
}
