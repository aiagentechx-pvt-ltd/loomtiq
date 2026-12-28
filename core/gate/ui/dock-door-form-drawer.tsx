import { useId, useState, type FormEvent } from 'react';
import { saveDockDoorSchema, type DockDoor, type SaveDockDoorInput } from '@loomtiq/contracts';
import { EntityDrawer, InlineAlert, SwitchField, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { WriteErrorCode } from '@loomtiq/write/envelope';
import { fieldErrorsOf } from './field-errors';
import type { GateApi } from './gate-api';
import { useGateCommand } from './use-gate-command';

export interface DockDoorFormDrawerProps {
  api: Pick<GateApi, 'saveDockDoor'>;
  /** The door to change, or null to add one. */
  door: DockDoor | null;
  onClose: () => void;
  onSaved: () => void;
  /** Somebody else changed the door after it was read. */
  onChangedMeanwhile: (door: DockDoor) => void;
}

/** The fields a refusal can point to. Any other refusal is said above them. */
const DOOR_FIELDS = ['code', 'name', 'status'] as const;

interface DoorDraft {
  code: string;
  name: string;
  isActive: boolean;
}

function draftOf(door: DockDoor | null): DoorDraft {
  return {
    code: door?.code ?? '',
    name: door?.name ?? '',
    isActive: door === null || door.status === 'active',
  };
}

/** Everything the command carries except its id and its date. */
function doorBody(door: DockDoor | null, draft: DoorDraft) {
  return {
    ...(door === null ? {} : { dockDoorId: door.id }),
    expectedVersion: door?.version ?? null,
    code: draft.code,
    name: draft.name,
    status: draft.isActive ? 'active' : 'inactive',
  };
}

function useSaveDoor(props: DockDoorFormDrawerProps) {
  const { api, door, onSaved, onChangedMeanwhile } = props;
  const t = useMessages();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const sending = useGateCommand<SaveDockDoorInput>({
    post: (command) => api.saveDockDoor(command),
    onSaved,
    onRefused: (failure) => {
      if (door !== null && failure.code === WriteErrorCode.conflict) {
        onChangedMeanwhile(door);
      }
      setFieldErrors(
        Object.fromEntries((failure.fields ?? []).map(({ field, message }) => [field, message])),
      );
    },
  });

  function save(draft: DoorDraft) {
    if (sending.held) {
      void sending.submit(sending.held);
      return;
    }
    sending.clearFailure();
    const missing = {
      ...(draft.code.trim() === '' ? { code: t('gate.dockDoor.form.codeNeeded') } : {}),
      ...(draft.name.trim() === '' ? { name: t('gate.dockDoor.form.nameNeeded') } : {}),
    };
    const body = doorBody(door, draft);
    const parsed = saveDockDoorSchema.safeParse({ ...sending.envelopeFor(body), ...body });
    setFieldErrors(parsed.success ? {} : { ...fieldErrorsOf(parsed.error), ...missing });
    if (parsed.success) void sending.submit(parsed.data);
  }

  return { ...sending, fieldErrors, save };
}

function DoorFields(props: {
  draft: DoorDraft;
  errors: Record<string, string>;
  isLocked: boolean;
  onChange: (draft: DoorDraft) => void;
}) {
  const { draft, errors, isLocked, onChange } = props;
  const t = useMessages();
  return (
    <>
      <TextField
        name="code"
        labelKey="gate.dockDoor.column.code"
        required
        value={draft.code}
        error={errors.code}
        disabled={isLocked}
        onChange={(code) => onChange({ ...draft, code })}
      />
      <TextField
        name="name"
        labelKey="gate.dockDoor.column.name"
        required
        value={draft.name}
        error={errors.name}
        disabled={isLocked}
        onChange={(name) => onChange({ ...draft, name })}
      />
      <SwitchField
        labelKey="gate.dockDoor.form.active"
        hint={t('gate.dockDoor.form.active.hint')}
        checked={draft.isActive}
        error={errors.status}
        disabled={isLocked}
        onChange={(isActive) => onChange({ ...draft, isActive })}
      />
    </>
  );
}

/** Adds a door or changes one. A refusal stays in the drawer with what was typed. */
export function DockDoorFormDrawer(props: DockDoorFormDrawerProps) {
  const { door, onClose } = props;
  const t = useMessages();
  const formId = useId();
  const [draft, setDraft] = useState(() => draftOf(door));
  const { save, failure, fieldErrors, isBusy, isLocked } = useSaveDoor(props);

  const isOnField = DOOR_FIELDS.some((field) => fieldErrors[field] !== undefined);

  function submit(event: FormEvent) {
    event.preventDefault();
    save(draft);
  }

  return (
    <EntityDrawer
      open
      mode={door === null ? 'create' : 'edit'}
      title={
        door === null
          ? t('gate.dockDoor.form.createTitle')
          : t('gate.dockDoor.form.editTitle', { code: door.code, name: door.name })
      }
      formId={formId}
      busy={isBusy}
      onClose={() => {
        if (!isBusy) onClose();
      }}
    >
      <div className="lq-drawer-form">
        <form id={formId} onSubmit={submit} noValidate>
          {failure && !isOnField ? <InlineAlert tone="error" title={failure.message} /> : null}
          <DoorFields draft={draft} errors={fieldErrors} isLocked={isLocked} onChange={setDraft} />
        </form>
      </div>
    </EntityDrawer>
  );
}
