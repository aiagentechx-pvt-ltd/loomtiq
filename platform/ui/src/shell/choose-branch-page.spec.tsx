import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ChooseBranchPage,
  type ChooseBranchOption,
  type ChooseBranchPageProps,
} from './choose-branch-page';

const priya = { name: 'Priya Nair', code: '104382' };

const four: ChooseBranchOption[] = [
  { id: 'b1002', code: '1002', name: 'Hillside plant', division: 'Assembly' },
  { id: 'b1004', code: '1004', name: 'Northgate assembly plant', division: 'Packing' },
  { id: 'b1007', code: '1007', name: 'Oakdale dyeing unit', division: null },
];

const fourteen: ChooseBranchOption[] = [
  ...four,
  ...Array.from({ length: 9 }, (_, index) => ({
    id: `b20${index}`,
    code: `20${index}`,
    name: `Mill ${index}`,
  })),
];

  const onOpen = vi.fn();
  const onSignOut = vi.fn();
  const view = render(
      <ChooseBranchPage
        employee={priya}
        branches={four}
        onOpen={onOpen}
        onSignOut={onSignOut}
        {...props}
      />
    </UiKitProvider>,
  );
  return { ...view, onOpen, onSignOut };
}

afterEach(cleanup);

describe('ChooseBranchPage', () => {
    expect(screen.getByText('You can work in 4 branches. Choose one to start.')).toBeTruthy();
    const group = screen.getByRole('group', { name: 'Your branches' });
    // No search for a short list.
    expect(screen.queryByLabelText('Search by branch name or code')).toBeNull();
    expect(screen.getByText('Employee code 104382')).toBeTruthy();
  });

    const { onOpen } = renderPage();
    await userEvent.keyboard('{Enter}');
  });

    const { onOpen } = renderPage();
  });

  });

    renderPage({ branches: fourteen });
    expect(screen.getByText('You can work in 14 branches. Choose one to start.')).toBeTruthy();
    const search = screen.getByLabelText('Search by branch name or code');
    await userEvent.type(search, 'northgate');
    await userEvent.clear(search);
    await userEvent.type(search, '1007');
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
  });

    renderPage({ branches: fourteen });
    await userEvent.type(screen.getByLabelText('Search by branch name or code'), 'quarry');
    expect(screen.getByRole('group', { name: '0 of 14 branches' })).toBeTruthy();
    expect(screen.getByText('No branch matches “quarry”')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
  });

    renderPage({
      branches: four.filter((branch) => branch.id !== 'b1002'),
      lost: { name: 'Hillside plant' },
    });
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Hillside plant is no longer available');
    expect(screen.getByText('You can work in 3 branches. Choose one to start.')).toBeTruthy();
  });

    const { onSignOut } = renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onSignOut).toHaveBeenCalled();
  });
});
