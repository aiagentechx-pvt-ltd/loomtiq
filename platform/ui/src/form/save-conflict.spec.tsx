import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { SaveConflictView } from './save-conflict';

afterEach(() => {
  cleanup();
});

describe('save conflict view', () => {
  it('names who saved, when, and offers re-apply only for edited fields', () => {
    const onReapply = vi.fn();
    render(
      <UiKitProvider timeZone="Asia/Kolkata">
        <SaveConflictView
          changedBy="Demo Manager"
          changedAt="2026-10-26T03:44:00.000Z"
          fields={[
            {
              id: 'title',
              label: 'Title',
              latest: 'Harbour note',
              userValue: 'My title',
              userEdited: true,
              serverChanged: true,
            },
            {
              id: 'code',
              label: 'Code',
              latest: 'N-002',
              userEdited: false,
              serverChanged: true,
              previous: 'N-001',
            },
          ]}
          onReapply={onReapply}
          onReapplyAll={() => undefined}
          onSave={() => undefined}
        />
      </UiKitProvider>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Your save was not applied. Updated by Demo Manager · 26 Oct 2026, 09:14.',
    );
    expect(screen.getByRole('complementary', { name: 'Your edits' })).toHaveTextContent('My title');
    expect(screen.getByRole('complementary', { name: 'Your edits' })).not.toHaveTextContent(
      'N-001',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Re-apply' }));
    expect(onReapply).toHaveBeenCalledWith('title');
  });
});
