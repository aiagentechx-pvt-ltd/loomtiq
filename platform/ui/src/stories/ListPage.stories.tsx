import type { Meta, StoryObj } from '@storybook/react-vite';
import { ListPage, type ListRequest, type ListResponse } from '../list/list-page';
import { LIST_SEARCH_DEBOUNCE_MS } from '../patterns/list-query';
import { translate } from '../i18n/translate';

const meta = { title: 'ListPage', component: ListPage } satisfies Meta<typeof ListPage>;
export default meta;
type Story = StoryObj<typeof meta>;

interface StyleRow {
  id: string;
  code: string;
  title: string;
}

const rows: StyleRow[] = [
  { id: '1', code: 'N-001', title: 'Harbour note' },
  { id: '2', code: 'N-002', title: 'Reference note 2' },
];

const actions = { view: true, create: true, update: true, deactivate: true } as const;

function loadNotes(request: ListRequest): Promise<ListResponse<StyleRow>> {
  const term = request.search.trim().toLowerCase();
  const matched =
    term.length === 0
      ? rows
      : rows.filter((row) => `${row.code} ${row.title}`.toLowerCase().includes(term));
  return Promise.resolve({
    rows: matched,
    total: matched.length,
    activeCount: matched.length,
    inactiveCount: 0,
  });
}

export const Notes: Story = {
  parameters: {
    docs: {
      description: {
        story: `The search field updates immediately. The list reloads ${LIST_SEARCH_DEBOUNCE_MS} ms after the last change, from page 1.`,
      },
    },
  },
  args: {
    titleKey: 'list.entity.Notes',
    entityKey: 'list.entity.notes',
    recordKey: 'list.entity.note',
    actions,
    columns: [{ field: 'id' }],
    codeOf: (row) => row.id,
    load: loadNotes,
  },
  render: () => (
    <ListPage<StyleRow>
      titleKey="list.entity.Notes"
      entityKey="list.entity.notes"
      recordKey="list.entity.note"
      scopeNote={translate('page.scopeNote', { organisation: 'Northwind Foods' })}
      actions={actions}
      columns={[
        { field: 'code', headerName: translate('form.field.code'), type: 'code', filter: true },
        { field: 'title', headerName: translate('form.field.title'), filter: true },
      ]}
      codeOf={(row) => row.code}
      load={loadNotes}
      whereUsed={() => []}
    />
  ),
};
