import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { Button } from './controls';
import { ConfirmDialog } from './dialogs';
import { EntityDrawer, EntityPage } from './patterns';

function renderIn(node: ReactNode) {
  return render(<UiKitProvider timeZone="Asia/Kolkata">{node}</UiKitProvider>);
}

afterEach(cleanup);

// while a request runs, its button says so and ignores another click.
describe('busy buttons', () => {
  it('marks a busy button and ignores clicks on it', () => {
    const onClick = vi.fn();
    render(
      <Button primary busy onClick={onClick}>
        Save
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('leaves an idle button clickable and not busy', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).not.toHaveAttribute('aria-busy');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('holds the confirm dialog action while it runs', async () => {
    const onConfirm = vi.fn();
    renderIn(
      <ConfirmDialog
        open
        titleKey="form.confirm.moveTitle"
        body="Body"
        confirmKey="form.confirm.move"
        busy
        onConfirm={onConfirm}
        onCancel={() => {}}
      />,
    );
    const confirm = await screen.findByRole('button', { name: 'Move branch' });
    expect(confirm).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(confirm);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('holds the drawer primary button while it saves', async () => {
    renderIn(<EntityDrawer open mode="create" formId="f" busy onClose={() => {}} />);
    expect(await screen.findByRole('button', { name: 'Create' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });

  it('holds the record page Save while it saves', () => {
    const onSave = vi.fn();
    renderIn(<EntityPage busy onSave={onSave} onCancel={() => {}} />);
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(save);
    expect(onSave).not.toHaveBeenCalled();
  });
});
