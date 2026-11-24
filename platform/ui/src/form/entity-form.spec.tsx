import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { UiKitProvider } from '../provider/ui-provider';
import { EntityForm } from './entity-form';
import type { WriteFailure } from '../patterns/write-errors';

const schema = z.object({
  code: z.string().min(1, 'Code is required.'),
  title: z.string().min(1, 'Title is required.'),
});

function renderForm(node: ReactNode) {
  return render(<UiKitProvider timeZone="Asia/Kolkata">{node}</UiKitProvider>);
}

afterEach(() => {
  cleanup();
});

describe('entity form', () => {
  it('renders a password field as a masked input', () => {
    renderForm(
      <EntityForm
        schema={z.object({ password: z.string() })}
        defaultValues={{ password: '' }}
        fields={[
          { name: 'password', labelKey: 'form.field.password', required: true, type: 'password' },
        ]}
        onSubmit={() => true}
      />,
    );
    const input = screen.getByLabelText(/Password/);
    expect(input).toHaveAttribute('type', 'password');
    expect(input).toHaveAttribute('autocomplete', 'new-password');
  });

  it('groups fields under titled sections, with the lead in the first', () => {
    renderForm(
      <EntityForm
        schema={schema}
        defaultValues={{ code: '', title: '' }}
        lead={<p>Lead</p>}
        fields={[
          {
            name: 'code',
            labelKey: 'form.field.code',
            section: { titleKey: 'form.section.general' },
          },
          {
            name: 'title',
            labelKey: 'form.field.title',
            section: { titleKey: 'form.section.legal', noteKey: 'company.legal.note' },
          },
        ]}
        onSubmit={() => true}
      />,
    );
    const general = screen.getByRole('region', { name: 'General' });
    expect(general).toHaveTextContent('Lead');
    expect(general).toContainElement(screen.getByLabelText(/Code/));
    const legal = screen.getByRole('region', { name: 'Legal details' });
    expect(legal).toHaveTextContent('Documents this company issues use these legal details.');
    expect(legal).toContainElement(screen.getByLabelText(/Title/));
  });

  it('summarises invalid fields and focuses that summary', async () => {
    renderForm(
      <EntityForm
        schema={schema}
        defaultValues={{ code: '', title: '' }}
        fields={[
          { name: 'code', labelKey: 'form.field.code', required: true },
          { name: 'title', labelKey: 'form.field.title', required: true },
        ]}
        onSubmit={() => true}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const summary = await screen.findByText('Please fix the highlighted fields.');
    const alert = summary.closest('[role="alert"]') as HTMLElement;
    // One line, then each message once as a link, without the field name before it.
    expect(within(alert).getAllByRole('paragraph')).toHaveLength(1);
    expect(alert).not.toHaveTextContent('fields need attention');
    const link = within(alert).getAllByRole('button')[0];
    expect(link).toHaveTextContent(/^Code is required\.$/);
    expect(link).toHaveClass('lq-form-summary-link');
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /Code/ })).toHaveFocus();
    });
  });

  it('maps a known field error from the write envelope', async () => {
    function Harness() {
      const [failure, setFailure] = useState<WriteFailure | null>(null);
      return (
        <EntityForm
          schema={schema}
          defaultValues={{ code: 'N-001', title: 'Harbour' }}
          fields={[
            { name: 'code', labelKey: 'form.field.code', required: true },
            { name: 'title', labelKey: 'form.field.title', required: true },
          ]}
          failure={failure}
          onSubmit={() => {
            setFailure({
              code: 'WRITE-001',
              message: 'The request is not valid.',
              fields: [{ field: 'code', message: 'Code is already in use.' }],
            });
            return false;
          }}
        />
      );
    }
    renderForm(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    // Under the field, and as the summary's link to it.
    expect(await screen.findAllByText('Code is already in use.')).toHaveLength(2);
    expect(screen.getByText('Please fix the highlighted fields.')).toBeInTheDocument();
  });
  it('shows a field hint and ties it to the input', () => {
    renderForm(
      <EntityForm
        schema={schema}
        defaultValues={{ code: '', title: '' }}
        fields={[
          {
            name: 'code',
            labelKey: 'form.field.code',
            required: true,
            hintKey: 'organisation.code.hint',
          },
        ]}
        onSubmit={() => true}
      />,
    );
    expect(screen.getByRole('textbox', { name: /Code/ })).toHaveAccessibleDescription(
      'Fixed after saving',
    );
  });

  it('replaces the hint with the error once the field is invalid', async () => {
    renderForm(
      <EntityForm
        schema={schema}
        defaultValues={{ code: '', title: 'Harbour' }}
        fields={[
          {
            name: 'code',
            labelKey: 'form.field.code',
            required: true,
            hintKey: 'organisation.code.hint',
          },
        ]}
        onSubmit={() => true}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /Code/ })).toHaveAccessibleDescription(
        'Code is required.',
      );
    });
    expect(screen.queryByText('Fixed after saving')).not.toBeInTheDocument();
  });

  it('drops the required legend when asked', () => {
    renderForm(
      <EntityForm
        schema={schema}
        defaultValues={{ code: '', title: '' }}
        fields={[{ name: 'code', labelKey: 'form.field.code', required: true }]}
        legend={false}
        onSubmit={() => true}
      />,
    );
    expect(screen.queryByText('Required fields are marked with *')).not.toBeInTheDocument();
  });

  it('keeps the legend by default', () => {
    renderForm(
      <EntityForm
        schema={schema}
        defaultValues={{ code: '', title: '' }}
        fields={[{ name: 'code', labelKey: 'form.field.code', required: true }]}
        readOnly
        onSubmit={() => true}
      />,
    );
    expect(screen.getByText('Required fields are marked with *')).toBeInTheDocument();
    expect(screen.getByText('You can view this record.')).toBeInTheDocument();
  });
});

describe('entity form while it saves', () => {
  it('sends one save for a double click and marks Save busy until it settles', async () => {
    let settle: (value: boolean) => void = () => {};
    const onSubmit = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          settle = resolve;
        }),
    );
    renderForm(
      <EntityForm
        schema={schema}
        defaultValues={{ code: 'A1', title: 'Packing film' }}
        fields={[
          { name: 'code', labelKey: 'form.field.code', required: true },
          { name: 'title', labelKey: 'form.field.name', required: true },
        ]}
        onSubmit={onSubmit}
      />,
    );
    const save = screen.getByRole('button', { name: 'Save' });
    fireEvent.click(save);
    await waitFor(() => {
      expect(save).toHaveAttribute('aria-busy', 'true');
    });
    fireEvent.click(save);
    fireEvent.submit(save.closest('form') as HTMLFormElement);
    settle(true);
    await waitFor(() => {
      expect(save).not.toHaveAttribute('aria-busy');
    });
    expect(onSubmit).toHaveBeenCalledOnce();
  });
});

describe('reporting a running save', () => {
  it('tells the screen while the save runs', async () => {
    let settle: (value: boolean) => void = () => {};
    const onSubmittingChange = vi.fn();
    renderForm(
      <EntityForm
        schema={schema}
        defaultValues={{ code: 'A1', title: 'Packing film' }}
        fields={[
          { name: 'code', labelKey: 'form.field.code', required: true },
          { name: 'title', labelKey: 'form.field.name', required: true },
        ]}
        onSubmittingChange={onSubmittingChange}
        onSubmit={() =>
          new Promise<boolean>((resolve) => {
            settle = resolve;
          })
        }
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(onSubmittingChange).toHaveBeenLastCalledWith(true);
    });
    settle(true);
    await waitFor(() => {
      expect(onSubmittingChange).toHaveBeenLastCalledWith(false);
    });
  });
});
