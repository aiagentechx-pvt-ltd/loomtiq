import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { ListPage } from './list-page';

afterEach(cleanup);

const note = { id: '1', code: 'N-001' };

// list-page.spec.tsx replaces the grid; this file draws the real one.
describe('list page grid', () => {
  it('#1121 TC1 names the actions column for a screen reader and draws no words in its header', async () => {
    render(
      <UiKitProvider timeZone="UTC">
        <ListPage
          titleKey="list.entity.Notes"
          entityKey="list.entity.notes"
          recordKey="list.entity.note"
          actions={{ view: true, create: true, update: true, deactivate: true }}
          columns={[{ field: 'code', headerName: 'Code' }]}
          codeOf={(row) => row.code}
          load={() => Promise.resolve({ rows: [note], total: 1, activeCount: 1, inactiveCount: 0 })}
        />
      </UiKitProvider>,
    );

    const header = await screen.findByRole('columnheader', { name: 'Row actions' });

    expect(header).toBeInTheDocument();
    expect(screen.getByText('Row actions')).toHaveClass('lq-sr-only');
  });
});
