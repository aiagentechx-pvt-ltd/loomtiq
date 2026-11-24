import { Button } from 'antd';
import { useEffect, useImperativeHandle, useRef, type ReactNode, type Ref } from 'react';
import { Controller, useForm, type DefaultValues, type FieldValues } from 'react-hook-form';
import type { ZodType } from 'zod';
import type { MessageKey } from '../i18n/en';
import { TextField } from '../components/fields';
import { busyButton } from '../components/busy';
import { FormSection } from '../components/patterns';
import { zodResolver } from '../patterns/zod-resolver';
import { mapWriteFailure, type WriteFailure } from '../patterns/write-errors';
import { useMessages } from '../provider/use-ui';

export interface FormField {
  name: string;
  labelKey: MessageKey;
  required?: boolean;
  optional?: boolean;
  /** `password` uses Ant Design Input.Password. Omitted fields stay text. */
  type?: 'text' | 'password';
  multiline?: boolean;
  /** A short line under the field. A field error takes its place. */
  hintKey?: MessageKey;
  /** Starts a titled section at this field. The fields after it belong to it until the next one. */
  section?: { titleKey: MessageKey; noteKey?: MessageKey };
}

interface FieldGroup {
  section?: FormField['section'];
  fields: FormField[];
}

function groupFields(fields: readonly FormField[]): FieldGroup[] {
  const groups: FieldGroup[] = [];
  for (const field of fields) {
    const current = groups.at(-1);
    if (field.section || !current) {
      groups.push({ section: field.section, fields: [field] });
    } else {
      current.fields.push(field);
    }
  }
  return groups;
}

export interface ChangedMark {
  name: string;
  previous: string;
  untouched: boolean;
}

export interface EntityFormHandle {
  submit: () => Promise<boolean>;
  setField: (name: string, value: string) => void;
  focusField: (name: string) => void;
}

export interface EntityFormProps<T extends FieldValues> {
  id?: string;
  schema: ZodType<T>;
  defaultValues: DefaultValues<T>;
  fields: readonly FormField[];
  readOnly?: boolean;
  /** The line that explains the * mark. On unless set to false. */
  legend?: boolean;
  hideActions?: boolean;
  submitKey?: 'form.save' | 'form.create' | 'conflict.save';
  failure?: WriteFailure | null;
  changed?: readonly ChangedMark[];
  onSubmit: (values: T) => Promise<boolean | undefined> | boolean | undefined;
  onCancel?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  /** Tells a drawer or page whose button submits this form that a save is running. */
  onSubmittingChange?: (submitting: boolean) => void;
  formRef?: Ref<EntityFormHandle>;
  /** Shown before the first field, in its group: a value the form does not edit, such as a code. */
  lead?: ReactNode;
  children?: ReactNode;
}

function messageOf(error: unknown): string | undefined {
  if (!error || typeof error !== 'object' || !('message' in error)) {
    return undefined;
  }
  return typeof error.message === 'string' ? error.message : undefined;
}

export function EntityForm<T extends FieldValues>({
  id = 'entity-form',
  schema,
  defaultValues,
  fields,
  readOnly = false,
  legend = true,
  hideActions = false,
  submitKey = 'form.save',
  failure,
  changed,
  onSubmit,
  onCancel,
  onDirtyChange,
  onSubmittingChange,
  formRef,
  lead,
  children,
}: EntityFormProps<T>) {
  const t = useMessages();
  const summaryRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef(false);
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;
  const form = useForm<T>({
    defaultValues,
    resolver: zodResolver(schema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
  });
  const { errors, isDirty, submitCount, isSubmitting } = form.formState;
  const onDirty = useRef(onDirtyChange);
  onDirty.current = onDirtyChange;
  const formApi = useRef(form);
  formApi.current = form;

  useEffect(() => {
    onDirty.current?.(isDirty);
  }, [isDirty]);

  const onSubmitting = useRef(onSubmittingChange);
  onSubmitting.current = onSubmittingChange;
  useEffect(() => {
    onSubmitting.current?.(isSubmitting);
  }, [isSubmitting]);

  useEffect(() => {
    if (!failure) {
      return;
    }
    const api = formApi.current;
    const mapped = mapWriteFailure(
      failure,
      fieldsRef.current.map((field) => field.name),
    );
    if (mapped.kind === 'conflict') {
      return;
    }
    api.clearErrors();
    for (const field of mapped.fieldErrors) {
      api.setError(field.field as never, { type: failure.code, message: field.message });
    }
    if (mapped.summary) {
      api.setError('root' as never, { type: failure.code, message: mapped.summary });
    }
    pendingFocus.current = true;
  }, [failure]);

  function focusField(name: string) {
    window.setTimeout(() => {
      document.getElementById(name)?.focus();
    }, 0);
  }

  function focusSummary() {
    pendingFocus.current = true;
  }

  const onSubmitRef = useRef(onSubmit);
  onSubmitRef.current = onSubmit;
  const fallbackRef = useRef<EntityFormHandle>(null);
  useImperativeHandle(formRef ?? fallbackRef, () => ({
    submit: () =>
      new Promise((resolve) => {
        void formApi.current.handleSubmit(
          async (values) => {
            try {
              const result = await onSubmitRef.current(values);
              resolve(result !== false);
            } catch {
              resolve(false);
            }
          },
          () => {
            focusSummary();
            resolve(false);
          },
        )();
      }),
    setField: (name, value) => {
      formApi.current.setValue(name as never, value as never, {
        shouldDirty: true,
        shouldValidate: true,
      });
    },
    focusField,
  }));

  const run = form.handleSubmit(
    async (values) => {
      await onSubmit(values);
    },
    () => {
      focusSummary();
    },
  );

  const entries = fields.flatMap((field) => {
    const message = messageOf(errors[field.name as keyof typeof errors]);
    return message ? [{ name: field.name, label: t(field.labelKey), message }] : [];
  });
  const rootMessage = messageOf(errors.root);
  if (rootMessage) {
    entries.push({ name: 'root', label: '', message: rootMessage });
  }
  const fieldCount = entries.filter((entry) => entry.name !== 'root').length;
  const showSummary = submitCount > 0 && entries.length > 0;

  useEffect(() => {
    if (!showSummary || !pendingFocus.current) {
      return;
    }
    pendingFocus.current = false;
    summaryRef.current?.focus();
    const first = fieldsRef.current.find((field) =>
      messageOf(formApi.current.getFieldState(field.name as never).error),
    );
    if (first) {
      focusField(first.name);
    }
  }, [showSummary, fieldCount, rootMessage]);
  const showLegend = legend && fields.some((field) => field.required);

  const renderField = (field: FormField) => {
    const mark = changed?.find((item) => item.name === field.name);
    return (
      <Controller
        key={field.name}
        name={field.name as never}
        control={form.control}
        render={({ field: control, fieldState }) => (
          <TextField
            id={field.name}
            name={field.name}
            labelKey={field.labelKey}
            required={field.required}
            optional={field.optional}
            multiline={field.multiline}
            value={typeof control.value === 'string' ? control.value : ''}
            readOnly={readOnly}
            type={field.type}
            error={fieldState.error?.message}
            changed={Boolean(mark)}
            hint={
              mark?.untouched
                ? t('conflict.untouched', {
                    field: t(field.labelKey),
                    previous: mark.previous,
                  })
                : field.hintKey && !fieldState.error
                  ? t(field.hintKey)
                  : undefined
            }
            inputRef={control.ref}
            onBlur={control.onBlur}
            onChange={control.onChange}
          />
        )}
      />
    );
  };

  return (
    <form
      id={id}
      className="lq-form"
      noValidate
      onSubmit={(event) => {
        // A second click or Enter while the save runs would send it twice.
        if (formApi.current.formState.isSubmitting) {
          event.preventDefault();
          return;
        }
        void run(event);
      }}
    >
      {showSummary ? (
        <div className="lq-form-summary" role="alert" tabIndex={-1} ref={summaryRef}>
          <p>{t('form.validation.summary')}</p>
          <ul>
            {entries.map((entry) => (
              <li key={entry.name}>
                {entry.name === 'root' ? (
                  <span>{entry.message}</span>
                ) : (
                  // The message already names the field ("Enter a code."), so it is not repeated.
                  <button
                    type="button"
                    className="lq-form-summary-link"
                    onClick={() => focusField(entry.name)}
                  >
                    {entry.message}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {showLegend ? <p className="lq-form-legend">{t('form.required.legend')}</p> : null}
      {readOnly ? <p className="lq-form-legend">{t('form.readOnly')}</p> : null}
      {groupFields(fields).map((group, index) =>
        group.section ? (
          <FormSection
            key={group.section.titleKey}
            titleKey={group.section.titleKey}
            noteKey={group.section.noteKey}
          >
            {index === 0 ? lead : null}
            {group.fields.map(renderField)}
          </FormSection>
        ) : (
          <div key={`fields-${String(index)}`} className="lq-form-grid">
            {index === 0 ? lead : null}
            {group.fields.map(renderField)}
          </div>
        ),
      )}
      {children}
      {hideActions || readOnly ? null : (
        <div className="lq-sticky-actions">
          {onCancel ? <Button onClick={onCancel}>{t('form.cancel')}</Button> : null}
          <Button type="primary" htmlType="submit" {...busyButton(isSubmitting)}>
            {t(submitKey)}
          </Button>
        </div>
      )}
    </form>
  );
}
