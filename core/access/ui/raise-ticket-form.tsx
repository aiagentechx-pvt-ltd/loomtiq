import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import { Button, LookupSelect, TextField, UnsavedChangesGuard } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { placeFailure } from './failure';
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  type SupportApi,
  type Ticket,
  type TicketAttachment,
  type TicketCategory,
  type TicketPriority,
} from './support-api';
import { CATEGORY_KEY, PRIORITY, useSizeLabel } from './support-labels';

/** The API's limits on a ticket and its files. */
const DESCRIPTION_MIN = 10;
const DESCRIPTION_MAX = 4000;
export const MAX_ATTACHMENTS = 5;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'application/pdf', 'text/plain'];
const DEFAULT_CATEGORY: TicketCategory = 'application-issue';
const DEFAULT_PRIORITY: TicketPriority = 'medium';

/** Request fields the form shows a message beside. */
const RAISE_FIELDS = ['module', 'category', 'priority', 'description'] as const;
type RaiseField = (typeof RAISE_FIELDS)[number];

export interface SupportModuleChoice {
  /** A module id from `/auth/menu`. */
  id: string;
  label: string;
}

interface Upload {
  /** Our own key: two files may share a name. */
  key: string;
  name: string;
  state: 'uploading' | 'done';
  attachment?: TicketAttachment;
}

export interface RaiseTicketFormProps {
  api: SupportApi;
  /** The modules the person can raise a ticket about. */
  modules: readonly SupportModuleChoice[];
  /** The module chosen when the form starts, such as the one of the screen the person is on. */
  defaultModule?: string;
  /** The screen's `X-Request-Id`, when it has one, so the desk can find the failed request. */
  requestId?: string;
  /** The ticket has unsaved input. */
  onDirtyChange?: (dirty: boolean) => void;
  /** The ticket was raised. Without it the form says so itself. The form is empty again. */
  onRaised?: (ticket: Ticket) => void;
  /** Something is asking to leave while the ticket has unsaved input: the guard opens. */
  leaving?: boolean;
  onLeavingStay?: () => void;
  onLeavingLeave?: () => void;
}

/**
 * Raise a support ticket (`POST /support/tickets`). Files upload first, at
 * most five. A required field says so when it is left and again on Raise; a refusal that names a
 * field is shown on that field.
 */
export function RaiseTicketForm({
  api,
  modules,
  defaultModule = '',
  requestId,
  onDirtyChange,
  onRaised,
  leaving = false,
  onLeavingStay,
  onLeavingLeave,
}: RaiseTicketFormProps) {
  const t = useMessages();
  const sizeLabel = useSizeLabel();
  const fileId = useId();
  const form = useRef<HTMLFormElement>(null);
  const [module, setModule] = useState<string>(defaultModule);
  const [category, setCategory] = useState<TicketCategory>(DEFAULT_CATEGORY);
  const [priority, setPriority] = useState<TicketPriority>(DEFAULT_PRIORITY);
  const [description, setDescription] = useState('');
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [errors, setErrors] = useState<Partial<Record<RaiseField, string>>>({});
  const [problems, setProblems] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Counts refused Raise presses, so focus moves to the first field in error after each. */
  const [refused, setRefused] = useState(0);
  const uploading = uploads.some((item) => item.state === 'uploading');
  const dirty =
    module !== defaultModule ||
    category !== DEFAULT_CATEGORY ||
    priority !== DEFAULT_PRIORITY ||
    description.trim() !== '' ||
    uploads.length > 0;
  const onDirtyRef = useRef(onDirtyChange);
  onDirtyRef.current = onDirtyChange;

  useEffect(() => {
    onDirtyRef.current?.(dirty);
  }, [dirty]);

  useEffect(() => {
    if (refused > 0) {
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [refused]);

  const moduleError = (value: string) => (value ? undefined : t('support.error.module'));
  const descriptionError = (value: string) => {
    const length = value.trim().length;
    return length < DESCRIPTION_MIN || length > DESCRIPTION_MAX
      ? t('support.error.description', { min: DESCRIPTION_MIN, max: DESCRIPTION_MAX })
      : undefined;
  };
  const showError = (field: RaiseField, error: string | undefined) => {
    setErrors(({ [field]: _cleared, ...rest }) => (error ? { ...rest, [field]: error } : rest));
  };

  function reset() {
    setModule(defaultModule);
    setCategory(DEFAULT_CATEGORY);
    setPriority(DEFAULT_PRIORITY);
    setDescription('');
    setUploads([]);
    setErrors({});
    setProblems([]);
  }

  async function addFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    const found: string[] = [];
    const accepted: { key: string; file: File }[] = [];
    let room = MAX_ATTACHMENTS - uploads.length;
    for (const file of files) {
      if (room <= 0) {
        found.push(t('support.error.tooManyFiles', { max: MAX_ATTACHMENTS }));
        break;
      }
      if (!ALLOWED_TYPES.includes(file.type)) {
        found.push(t('support.error.fileType', { name: file.name }));
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        found.push(t('support.error.fileSize', { name: file.name }));
        continue;
      }
      room -= 1;
      accepted.push({ key: crypto.randomUUID(), file });
    }
    // Every accepted file takes its place before the first upload starts, so the limit holds.
    setUploads((current) => [
      ...current,
      ...accepted.map(({ key, file }) => ({ key, name: file.name, state: 'uploading' as const })),
    ]);
    setProblems([...found]);
    for (const { key, file } of accepted) {
      let attachment: TicketAttachment | null = null;
      try {
        const result = await api.uploadAttachment(file);
        attachment = result.ok ? result.data : null;
      } catch {
        attachment = null;
      }
      if (attachment) {
        const stored = attachment;
        setUploads((current) =>
          current.map((item) =>
            item.key === key ? { ...item, state: 'done', attachment: stored } : item,
          ),
        );
      } else {
        found.push(t('support.error.upload', { name: file.name }));
        setUploads((current) => current.filter((item) => item.key !== key));
      }
    }
    setProblems(found);
  }

  async function submit(): Promise<boolean> {
    if (saving || uploading) {
      return false;
    }
    const found: Partial<Record<RaiseField, string>> = {};
    const text = description.trim();
    const missingModule = moduleError(module);
    const badDescription = descriptionError(text);
    if (missingModule) {
      found.module = missingModule;
    }
    if (badDescription) {
      found.description = badDescription;
    }
    setErrors(found);
    setProblems([]);
    setMessage(null);
    if (Object.keys(found).length > 0) {
      setRefused((count) => count + 1);
      return false;
    }
    setSaving(true);
    try {
      const body = {
        module,
        category,
        description: text,
        priority,
        attachmentIds: uploads.flatMap((item) => (item.attachment ? [item.attachment.id] : [])),
      };
      const result = await (requestId
        ? api.createTicket(body, { requestId })
        : api.createTicket(body));
      if (!result.ok) {
        // The draft stays as typed, so the person can correct it and send again.
        const placed = placeFailure(result.failure, RAISE_FIELDS);
        setErrors(placed.errors);
        setProblems(placed.summary ? [placed.summary] : []);
        setRefused((count) => count + 1);
        return false;
      }
      reset();
      if (onRaised) {
        onRaised(result.data);
      } else {
        setMessage(t('support.raised', { number: result.data.number }));
      }
      return true;
    } catch {
      setProblems([t('support.error.save')]);
      return false;
    } finally {
      setSaving(false);
    }
  }

  const uploadingCount = uploads.filter((item) => item.state === 'uploading').length;

  return (
    <form
      ref={form}
      noValidate
      aria-label={t('support.view.raise')}
      aria-busy={saving}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {message ? <p role="status">{message}</p> : null}
      {saving ? <p role="status">{t('support.sending')}</p> : null}
      {problems.length > 0 ? (
        <div role="alert">
          <ul>
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <LookupSelect
        name="module"
        labelKey="support.field.module"
        required
        disabled={saving}
        value={module}
        options={modules.map((item) => ({ value: item.id, label: item.label }))}
        error={errors.module}
        onChange={(value) => {
          setModule(value);
          showError('module', undefined);
        }}
        onBlur={() => showError('module', moduleError(module))}
      />
      <LookupSelect
        name="category"
        labelKey="support.field.category"
        required
        disabled={saving}
        value={category}
        options={TICKET_CATEGORIES.map((item) => ({ value: item, label: t(CATEGORY_KEY[item]) }))}
        error={errors.category}
        onChange={(value) => {
          setCategory(TICKET_CATEGORIES.find((item) => item === value) ?? DEFAULT_CATEGORY);
        }}
      />
      <LookupSelect
        name="priority"
        labelKey="support.field.priority"
        required
        disabled={saving}
        value={priority}
        options={TICKET_PRIORITIES.map((item) => ({ value: item, label: t(PRIORITY[item].key) }))}
        error={errors.priority}
        onChange={(value) => {
          setPriority(TICKET_PRIORITIES.find((item) => item === value) ?? DEFAULT_PRIORITY);
        }}
      />
      <TextField
        name="description"
        labelKey="support.field.description"
        required
        multiline
        disabled={saving}
        value={description}
        error={errors.description}
        hint={t('support.field.descriptionCount', {
          count: description.trim().length,
          max: DESCRIPTION_MAX,
        })}
        onChange={(value) => {
          setDescription(value);
          showError('description', undefined);
        }}
        onBlur={() => showError('description', descriptionError(description))}
      />
      <div>
        <label htmlFor={fileId}>{t('support.field.attachments')}</label>
        <p>{t('support.field.attachmentsHint', { max: MAX_ATTACHMENTS })}</p>
        <input
          id={fileId}
          type="file"
          multiple
          accept={ALLOWED_TYPES.join(',')}
          disabled={uploads.length >= MAX_ATTACHMENTS || uploading || saving}
          onChange={(event) => void addFiles(event)}
        />
        <p role="status">
          {uploadingCount > 0 ? t('support.uploadingCount', { count: uploadingCount }) : null}
        </p>
        {uploads.length > 0 ? (
          <ul aria-label={t('support.field.attachments')}>
            {uploads.map((item) => (
              <li key={item.key}>
                {item.state === 'uploading' ? (
                  t('support.uploadingFile', { name: item.name })
                ) : (
                  <>
                    {t('support.attachment', {
                      name: item.name,
                      size: item.attachment ? sizeLabel(item.attachment.size) : '',
                    })}{' '}
                    <Button
                      disabled={saving}
                      onClick={() => {
                        setUploads((current) => current.filter((other) => other.key !== item.key));
                      }}
                    >
                      {t('support.removeFile', { name: item.name })}
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <Button primary disabled={saving || uploading} onClick={() => void submit()}>
        {t('support.submit')}
      </Button>
      <UnsavedChangesGuard
        open={leaving && !saving}
        record={t('support.view.raise')}
        onStay={() => onLeavingStay?.()}
        onDiscard={() => {
          reset();
          onLeavingLeave?.();
        }}
        onSave={() => {
          void submit().then((sent) => {
            if (sent) {
              onLeavingLeave?.();
            } else {
              onLeavingStay?.();
            }
          });
        }}
      />
    </form>
  );
}
