import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Button } from './controls';
import { DateField, ReadOnlyField, TextField } from './fields';
import { ReviewDialog } from './dialogs';
import { EntityDrawer } from './patterns';
import { AuditMeta, StatusToast } from './states';
import { UnsavedChangesGuard } from './unsaved-changes';
import { AppShell } from '../shell/shell';
import { UiKitProvider } from '../provider/ui-provider';
import { useBranchClock } from '../provider/use-ui';

function renderIn(node: ReactNode) {
  return render(<UiKitProvider timeZone="Asia/Kolkata">{node}</UiKitProvider>);
}

const shell = {
  products: [{ id: 'loomtiq', labelKey: 'shell.product.loomtiq' as const, current: true }],
  scope: { organisation: 'Northwind Foods', company: 'Trading', branch: 'Main Branch' },
  notifications: { unread: 0, rows: [] },
  userName: 'Demo Manager',
  userRole: 'Planner',
  screenKey: 'nav.masterData.suppliers' as const,
  moduleKey: 'nav.masterData' as const,
};

// Globals are off, so Testing Library does not clean up on its own. An open drawer left mounted
// at the end of the file would run React work after the test environment is gone.
afterEach(cleanup);

describe('rendered copy', () => {
  it('puts the skip link through the catalog', () => {
    renderIn(<AppShell {...shell} />);
    expect(screen.getByRole('link', { name: 'Skip to content' })).toBeInTheDocument();
  });

  it('shows a required field error from the catalog', () => {
    renderIn(
      <TextField
        labelKey="form.field.code"
        name="code"
        required
        showLegend
        errorKey="form.cell.error"
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a value');
    expect(screen.getByText('Required fields are marked with *')).toBeInTheDocument();
  });

  it('formats an audit timestamp in the branch zone', () => {
    renderIn(
      <AuditMeta
        createdBy="Demo Manager"
        createdAt="2026-03-12T02:32:00.000Z"
        updatedBy="Sync integration"
        updatedAt="2026-10-26T03:44:00.000Z"
        version={7}
      />,
    );
    expect(screen.getByText('Created by Demo Manager · 12 Mar 2026, 08:02')).toBeInTheDocument();
    expect(
      screen.getByText('Updated by Sync integration · 26 Oct 2026, 09:14 · version 7'),
    ).toBeInTheDocument();
  });

  it('shows a date field as 26 Oct 2026', () => {
    renderIn(
      <DateField
        labelKey="form.field.effectiveFrom"
        name="effective"
        value="2026-10-26T03:44:00.000Z"
      />,
    );
    expect(screen.getByDisplayValue('26 Oct 2026')).toBeInTheDocument();
  });
});

describe('read-only record pieces', () => {
  beforeEach(() => {
    cleanup();
  });

  it('shows a read-only field as labelled text with no input', () => {
    renderIn(<ReadOnlyField labelKey="form.field.code" value="DEMO" locked />);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Code' })).toHaveTextContent('DEMO');
    expect(screen.getByRole('img', { name: 'Cannot be changed' })).toBeInTheDocument();
  });

  it('leaves the lock out unless asked', () => {
    renderIn(<ReadOnlyField labelKey="form.field.name" value="Northwind" />);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('draws the compact audit block without the version', () => {
    renderIn(
      <AuditMeta
        compact
        createdBy="Priya Nair"
        createdAt="2026-11-12T04:35:00.000Z"
        updatedBy="Ravi Menon"
        updatedAt="2026-11-18T09:02:00.000Z"
        version={3}
      />,
    );
    expect(screen.getByText('Created')).toBeInTheDocument();
    expect(screen.getByText('12 Nov 2026, 10:05 · Priya Nair')).toBeInTheDocument();
    expect(screen.getByText('Updated')).toBeInTheDocument();
    expect(screen.getByText('18 Nov 2026, 14:32 · Ravi Menon')).toBeInTheDocument();
    expect(screen.queryByText(/version/i)).not.toBeInTheDocument();
  });

  it('shows a status toast and closes it after its time', () => {
    vi.useFakeTimers();
    try {
      const onClose = vi.fn();
      renderIn(
        <StatusToast open onClose={onClose} seconds={6}>
          Organisation saved
        </StatusToast>,
      );
      expect(screen.getByRole('status')).toHaveTextContent('Organisation saved');
      act(() => {
        vi.advanceTimersByTime(6000);
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders no toast while closed', () => {
    renderIn(
      <StatusToast open={false} onClose={() => undefined}>
        Organisation saved
      </StatusToast>,
    );
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

describe('field hint', () => {
  beforeEach(() => {
    cleanup();
  });

  it('keeps the hint beside an error and describes the input with both', () => {
    renderIn(
      <TextField
        labelKey="form.field.code"
        name="code"
        hint="Up to 500 characters"
        error="Too long."
      />,
    );
    expect(screen.getByText('Up to 500 characters')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Code/ })).toHaveAccessibleDescription(
      'Too long. Up to 500 characters',
    );
  });
});

describe('browser autofill', () => {
  beforeEach(() => {
    cleanup();
  });

  it('keeps the browser from offering saved values in a text field', () => {
    renderIn(<TextField labelKey="form.field.code" name="code" />);
    expect(screen.getByRole('textbox', { name: /Code/ })).toHaveAttribute('autocomplete', 'off');
  });

  it('keeps the browser from offering saved values in a multi-line field', () => {
    renderIn(<TextField labelKey="form.field.code" name="address" multiline />);
    expect(screen.getByRole('textbox', { name: /Code/ })).toHaveAttribute('autocomplete', 'off');
  });
});

describe('unsaved-changes guard', () => {
  beforeEach(() => {
    cleanup();
  });

  const noop = () => undefined;

  it('names the record in a card, with the danger action first', () => {
    renderIn(
      <UnsavedChangesGuard
        open
        record="Northwind"
        detail="Organisation · NW"
        onStay={noop}
        onDiscard={noop}
        onSave={noop}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Unsaved changes' });
    expect(within(dialog).getByText('Northwind')).toBeInTheDocument();
    expect(within(dialog).getByText('Organisation · NW')).toBeInTheDocument();
    expect(within(dialog).queryByText(/Save changes to/)).not.toBeInTheDocument();
    const names = within(dialog)
      .getAllByRole('button')
      .map((button) => button.textContent)
      .filter((name) => ['Discard', 'Stay here', 'Save'].includes(name));
    expect(names).toEqual(['Discard', 'Stay here', 'Save']);
    expect(within(dialog).getByRole('button', { name: 'Stay here' })).toHaveFocus();
    expect(within(dialog).getByText('Northwind')).toHaveStyle({ fontWeight: '800' });
  });

  it('treats Escape as staying', () => {
    const onStay = vi.fn();
    const onDiscard = vi.fn();
    renderIn(
      <UnsavedChangesGuard
        open
        record="Northwind"
        onStay={onStay}
        onDiscard={onDiscard}
        onSave={noop}
      />,
    );
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onStay).toHaveBeenCalledTimes(1);
    expect(onDiscard).not.toHaveBeenCalled();
  });
});

describe('drawer and button options', () => {
  it('shows a drawer title the screen draws, in place of the generic one', async () => {
    renderIn(
      <EntityDrawer open mode="edit" title={<span>Anil Kumar</span>} onClose={() => {}}>
        <p>Body</p>
      </EntityDrawer>,
    );
    expect(await screen.findByText('Anil Kumar')).toBeInTheDocument();
    expect(screen.queryByText('Edit record')).not.toBeInTheDocument();
    expect(screen.getByText('Body').closest('.lq-root')).not.toBeNull();
  });

  it('sets Cancel and the primary button apart in one actions row', async () => {
    renderIn(<EntityDrawer open mode="create" formId="f" onClose={() => {}} />);
    const create = await screen.findByRole('button', { name: 'Create' });
    const row = create.closest('.lq-drawer-actions');
    expect(row).not.toBeNull();
    expect(row?.contains(screen.getByRole('button', { name: 'Cancel' }))).toBe(true);
  });

  it('keeps the generic title when the screen gives none', async () => {
    renderIn(<EntityDrawer open mode="create" onClose={() => {}} />);
    expect(await screen.findByText('New record')).toBeInTheDocument();
  });

  it('draws text and link buttons, keeping their names', () => {
    renderIn(
      <>
        <Button kind="text">Remove role</Button>
        <Button kind="link">Add role</Button>
      </>,
    );
    expect(screen.getByRole('button', { name: 'Remove role' })).toHaveClass('ant-btn-text');
    expect(screen.getByRole('button', { name: 'Add role' })).toHaveClass('ant-btn-link');
  });

  it('formats an instant inside a drawer in the provider time zone', async () => {
    function When() {
      return <span>{useBranchClock().formatDateTime('2026-11-25T05:12:00.000Z')}</span>;
    }
    renderIn(
      <EntityDrawer open mode="edit" onClose={() => {}}>
        <When />
      </EntityDrawer>,
    );
    expect(await screen.findByText(/10:42/)).toBeInTheDocument();
  });

  it('re-provides the kit inside a review dialog', async () => {
    renderIn(
      <ReviewDialog
        open
        title="Save 2 changes to Plant manager?"
        cancelLabel="Keep editing"
        confirmLabel="Save changes"
        onConfirm={() => {}}
        onCancel={() => {}}
      >
        <p>Changes</p>
      </ReviewDialog>,
    );
    expect((await screen.findByText('Changes')).closest('.lq-root')).not.toBeNull();
  });
});
