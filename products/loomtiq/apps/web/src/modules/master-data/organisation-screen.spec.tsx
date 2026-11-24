import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { organisationAlreadyExists, type OrganisationData } from '@loomtiq/contracts';
import { en, UiKitProvider } from '@loomtiq/ui/shell';
import { MemoryOrganisationApi, OrganisationScreen, type OrganisationApi } from '@loomtiq/org/ui';

const viewOnly = [{ module: 'master-data', menu: 'organisation', actions: ['view'] }];
const manager = [
  { module: 'master-data', menu: 'organisation', actions: ['view', 'save', 'edit'] },
];

const northwind: OrganisationData = {
  id: '0199b2a0-7c31-7abc-8def-000000000001',
  code: 'NW',
  name: 'Northwind',
  version: 1,
  createdAt: '2026-10-26T03:44:00.000Z',
  createdBy: 'dev@example.com',
  updatedAt: '2026-10-26T03:44:00.000Z',
  updatedBy: 'dev@example.com',
};

function renderScreen(
  api: OrganisationApi,
  grants: typeof manager,
  ActionsSlot?: (props: { children: ReactNode }) => ReactNode,
) {
  return render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <OrganisationScreen api={api} grants={grants} ActionsSlot={ActionsSlot} />
    </UiKitProvider>,
  );
}

describe('organisation screen', () => {
  it('uses the catalog sentence for a code that already exists', () => {
    expect(en['form.alreadyExists']).toBe(organisationAlreadyExists);
  });

  it('starts empty and summarises a blank save', async () => {
    renderScreen(new MemoryOrganisationApi(null), manager);
    expect(await screen.findByRole('textbox', { name: /Code/ })).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Please fix the highlighted fields.')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /Code/ })).toHaveFocus();
    });
  });

  it('saves the first organisation and then keeps the code read-only', async () => {
    const api = new MemoryOrganisationApi(null);
    renderScreen(api, manager);
    fireEvent.change(await screen.findByRole('textbox', { name: /Code/ }), {
      target: { value: 'NW' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), {
      target: { value: 'Northwind' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('group', { name: 'Code' })).toHaveTextContent('NW');
    expect(screen.queryByRole('textbox', { name: /Code/ })).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Cannot be changed' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Name/ })).toHaveValue('Northwind');
    expect(screen.getByRole('status')).toHaveTextContent('Organisation saved');
  });

  it('opens a view-only record as plain text, with no actions', async () => {
    renderScreen(new MemoryOrganisationApi(northwind), viewOnly);
    expect(await screen.findByRole('group', { name: 'Name' })).toHaveTextContent('Northwind');
    expect(screen.getByRole('group', { name: 'Code' })).toHaveTextContent('NW');
    expect(screen.queryByRole('img', { name: 'Cannot be changed' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(screen.queryByText('You can view this record.')).not.toBeInTheDocument();
  });

  it('tells a view-only user there is no organisation yet', async () => {
    renderScreen(new MemoryOrganisationApi(null), viewOnly);
    expect(await screen.findByText('No organisation yet')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByText('Fixed after saving')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('shows no legend and says the code is fixed after saving', async () => {
    renderScreen(new MemoryOrganisationApi(null), manager);
    expect(await screen.findByRole('textbox', { name: /Code/ })).toHaveAccessibleDescription(
      'Fixed after saving',
    );
    expect(screen.queryByText('Required fields are marked with *')).not.toBeInTheDocument();
  });

  it('puts a refused code on the field in place of the hint', async () => {
    const api = new MemoryOrganisationApi(null);
    api.create = () => ({
      ok: false,
      failure: {
        code: 'WRITE-001',
        message: organisationAlreadyExists,
        fields: [{ field: 'code', message: organisationAlreadyExists }],
      },
    });
    renderScreen(api, manager);
    fireEvent.change(await screen.findByRole('textbox', { name: /Code/ }), {
      target: { value: 'NW' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), {
      target: { value: 'Northwind' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /Code/ })).toHaveAccessibleDescription(
        'Already exists',
      );
    });
    expect(screen.queryByText('Fixed after saving')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('renders its actions into the slot it is given and still saves', async () => {
    const slot = document.createElement('div');
    document.body.append(slot);
    const api = new MemoryOrganisationApi(northwind);
    const view = renderScreen(api, manager, ({ children }) => createPortal(children, slot));
    const name = await screen.findByRole('textbox', { name: /Name/ });
    expect(within(view.container).queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    fireEvent.change(name, { target: { value: 'Northwind Foods' } });
    fireEvent.click(within(slot).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Organisation saved');
    expect(api.load().data?.name).toBe('Northwind Foods');
    slot.remove();
  });

  it('hands saving to the conflict view while a conflict is open', async () => {
    const slot = document.createElement('div');
    document.body.append(slot);
    const api = new MemoryOrganisationApi(northwind);
    renderScreen(api, manager, ({ children }) => createPortal(children, slot));
    fireEvent.change(await screen.findByRole('textbox', { name: /Name/ }), {
      target: { value: 'My name' },
    });
    api.touch('Newer name');
    fireEvent.click(within(slot).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Your save was not applied.');
    expect(within(slot).queryByRole('button')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Re-apply' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save again' }));
    await waitFor(() => {
      expect(api.load().data?.name).toBe('My name');
    });
    slot.remove();
  });

  it('puts Already exists on the code field', async () => {
    const api = new MemoryOrganisationApi(northwind);
    renderScreen(api, manager);
    expect(await screen.findByRole('group', { name: 'Code' })).toHaveTextContent('NW');
    const duplicate = api.create({ code: 'NW', name: 'Other' });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.failure.fields?.[0]?.message).toBe('Already exists');
    }
  });

  it('keeps the draft and re-applies it after a newer save', async () => {
    const api = new MemoryOrganisationApi(northwind);
    renderScreen(api, manager);
    const name = await screen.findByRole('textbox', { name: /Name/ });
    fireEvent.change(name, { target: { value: 'My name' } });
    api.touch('Newer name');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Your save was not applied.');
    expect(screen.getByRole('alert')).toHaveTextContent('Demo Clerk');
    fireEvent.click(screen.getByRole('button', { name: 'Re-apply' }));
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /Name/ })).toHaveValue('My name');
    });
  });

  it('shows who created and updated it, with no version or history', async () => {
    renderScreen(new MemoryOrganisationApi(northwind), viewOnly);
    expect(await screen.findByText('Created')).toBeInTheDocument();
    expect(screen.getAllByText('26 Oct 2026, 09:14 · dev@example.com')).toHaveLength(2);
    expect(screen.queryByText(/version/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'View history' })).not.toBeInTheDocument();
  });

  it('shows a load error and retries', async () => {
    const api: OrganisationApi = {
      load: () => ({ ok: false }),
      create: () => ({
        ok: false,
        failure: { code: 'WRITE-001', message: 'The request is not valid.' },
      }),
      update: () => ({
        ok: false,
        failure: { code: 'WRITE-001', message: 'The request is not valid.' },
      }),
      history: () => [],
    };
    let calls = 0;
    api.load = () => {
      calls += 1;
      return calls === 1 ? { ok: false } : { ok: true, data: northwind };
    };
    renderScreen(api, manager);
    expect(await screen.findByText(/Organisation could not be loaded/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByDisplayValue('Northwind')).toBeInTheDocument();
  });
});
