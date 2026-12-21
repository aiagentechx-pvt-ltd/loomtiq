import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../../provider/ui-provider';
import { installViewport } from '../../test/viewport';
import type { NavGroup } from '../nav-types';
import { PageFrame } from '../page-frame';
import { ShellFrame } from '../shell-frame';
import { LayoutProvider, useLayout, type LayoutApi } from './layout-provider';
import { useAside, useShellSlots, type ShellSlots } from './slots';

const navigation: NavGroup[] = [
  {
    key: 'master-data',
    labelKey: 'nav.masterData',
    links: [
      { key: 'organisation', labelKey: 'nav.masterData.organisation' },
      { key: 'companies', labelKey: 'nav.masterData.companies' },
    ],
  },
];

const memory = { getItem: () => null, setItem: () => undefined };
// These specs are about the page and its side panel, which the screen-list tree leaves in view.
const treeFrame = { nav: 'C', rail: 'labels' } as const;

let layout: LayoutApi;

function Frame({ children }: { children: ReactNode }) {
  const api = useLayout();
  layout = api;
  return (
    <ShellFrame
      config={api.config}
      navigation={navigation}
      selectedKey="organisation"
      onNavigate={() => undefined}
      onConfigChange={api.update}
    >
      {children}
    </ShellFrame>
  );
}

function Draft({ label }: { label: string }) {
  const [value, setValue] = useState('');
  return <input aria-label={label} value={value} onChange={(e) => setValue(e.target.value)} />;
}

function AsideState() {
  const aside = useAside();
  return <output aria-label="Aside state">{`${aside.enabled}:${aside.open}`}</output>;
}

function Page({ aside = true, footer = true }: { aside?: boolean; footer?: boolean }) {
  return (
    <PageFrame
      crumbs={[{ labelKey: 'nav.masterData' }]}
      titleKey="nav.masterData.organisation"
      actions={<button type="button">Save</button>}
      aside={
        aside
          ? { titleKey: 'nav.masterData.companies', content: <Draft label="Note" /> }
          : undefined
      }
      footer={footer ? <button type="button">Post</button> : undefined}
      footerStart={footer ? <span>Three lines</span> : undefined}
    >
      <Draft label="Draft" />
      <AsideState />
    </PageFrame>
  );
}

function renderShell(page: ReactNode = <Page />) {
  const view = render(
    <LayoutProvider storage={memory} initialLayout={treeFrame}>
      <Frame>{page}</Frame>
    </LayoutProvider>,
  );
  return { ...view, slot: (name: string) => slotOf(view.container, name) };
}

function slotOf(container: HTMLElement, name: string): HTMLElement {
  const node = container.querySelector<HTMLElement>(`[data-slot="${name}"]`);
  if (!node) {
    throw new Error(`no ${name} slot`);
  }
  return node;
}

function typeDraft(label = 'Draft') {
  const input = screen.getByRole('textbox', { name: label });
  fireEvent.change(input, { target: { value: 'unsaved' } });
  return input;
}

const toggle = () => screen.getByRole('button', { name: 'Side panel' });

let viewport: ReturnType<typeof installViewport> | undefined;

// The first render of the shell is slow. Pay for it here, under the hook's timeout, so no test's own
// timeout carries it.
beforeAll(() => {
  const warmUpViewport = installViewport(1400);
  renderShell();
  cleanup();
  warmUpViewport.restore();
});

beforeEach(() => {
  viewport = installViewport(1400);
});

afterEach(() => {
  cleanup();
  viewport?.restore();
  viewport = undefined;
});

describe('PageFrame outside a shell', () => {
  it('renders the page inline, as it always has', () => {
    const { container } = render(
      <UiKitProvider>
        <PageFrame
          crumbs={[{ labelKey: 'nav.masterData' }, { labelKey: 'nav.masterData.organisation' }]}
          titleKey="nav.masterData.organisation"
          actions={<button type="button">Save</button>}
        >
          <p>Body</p>
        </PageFrame>
      </UiKitProvider>,
    );
    // The order PageFrame had before the slots existed: breadcrumb, heading row, then the page.
    const page = container.querySelector('.lq-page');
    expect([...(page?.children ?? [])].map((child) => child.className || child.tagName)).toEqual([
      'lq-breadcrumb',
      'lq-page-heading',
      'lq-page-body',
    ]);
    expect(page?.querySelector('.lq-breadcrumb nav')?.textContent).toBe('Master data/Organisation');
    expect(page?.querySelector('.lq-page-heading')?.innerHTML).toBe(
      '<header><h1>Organisation</h1></header><button type="button">Save</button>',
    );
  });

  it('shows a footer inline and has no side panel toggle', () => {
    render(
      <UiKitProvider>
        <Page />
      </UiKitProvider>,
    );
    const page = document.querySelector<HTMLElement>('.lq-page');
    expect(within(page as HTMLElement).getByRole('button', { name: 'Post' })).toBeTruthy();
    expect(within(page as HTMLElement).getByText('Three lines')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /side panel/ })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Note' })).toBeNull();
    expect(screen.getByRole('status', { name: 'Aside state' })).toHaveTextContent('false:false');
  });
});

describe('PageFrame in the shell', () => {
  it('moves the title and footer between the page and the shell without remounting the page', () => {
    const { container, slot } = renderShell();
    act(() => layout.update({ pageChrome: 'page' }));
    // The page body, apart from the title and footer slots.
    const content = container.querySelector<HTMLElement>('.lq-frame-main') as HTMLElement;
    expect(within(content).getByRole('heading', { name: 'Organisation' })).toBeTruthy();
    expect(within(content).getByRole('button', { name: 'Post' })).toBeTruthy();
    expect(slot('shell-header')).toBeEmptyDOMElement();
    expect(slot('shell-footer')).toBeEmptyDOMElement();
    const input = typeDraft();

    act(() => layout.update({ pageChrome: 'shell' }));
    expect(within(content).queryByRole('heading', { name: 'Organisation' })).toBeNull();
    expect(
      within(slot('shell-header')).getByRole('heading', { name: 'Organisation' }),
    ).toBeTruthy();
    // The slots are inside main, so the skip link lands on the title and the page actions.
    const main = screen.getByRole('main');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(main).toHaveAttribute('id', 'main');
    expect(within(main).getByRole('heading', { name: 'Organisation' })).toBeTruthy();
    expect(within(main).getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(within(main).getByRole('button', { name: 'Post' })).toBeTruthy();
    expect(within(slot('shell-header')).getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(within(slot('shell-footer')).getByRole('button', { name: 'Post' })).toBeTruthy();
    expect(within(slot('shell-footer')).getByText('Three lines')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Draft' })).toBe(input);
    expect(input).toHaveValue('unsaved');

    act(() => layout.update({ pageChrome: 'page' }));
    expect(within(content).getByRole('heading', { name: 'Organisation' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Draft' })).toBe(input);
    expect(input).toHaveValue('unsaved');
  });

  it('keeps the page and the side panel content mounted through every layout change', () => {
    renderShell();
    const input = typeDraft();
    fireEvent.click(toggle());
    const note = typeDraft('Note');
    for (const patch of [
      { navSide: 'end' as const },
      { rail: 'icons' as const },
      { rail: 'hidden' as const },
      { nav: 'B' as const },
      { aside: { mode: 'overlay' as const } },
      { collapsed: true },
      { pageChrome: 'page' as const },
      { navSide: 'start' as const, rail: 'labels' as const, nav: 'A' as const },
    ]) {
      act(() => layout.update(patch));
      expect(screen.getByRole('textbox', { name: 'Draft' })).toBe(input);
      expect(input).toHaveValue('unsaved');
      expect(screen.getByRole('textbox', { name: 'Note' })).toBe(note);
      expect(note).toHaveValue('unsaved');
    }
  });

  it('opens the side panel beside the work area in push mode and over it in overlay mode', () => {
    const { container, slot } = renderShell();
    expect(screen.getByRole('status', { name: 'Aside state' })).toHaveTextContent('true:false');
    expect(screen.queryByRole('complementary', { name: 'Companies' })).toBeNull();
    expect(slot('shell-aside')).toBeEmptyDOMElement();
    const show = toggle();
    expect(show).toHaveAttribute('aria-pressed', 'false');
    expect(show.closest('.lq-page-heading')).not.toBeNull();
    fireEvent.click(show);

    expect(layout.config.aside.open).toBe(true);
    expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('status', { name: 'Aside state' })).toHaveTextContent('true:true');
    const panel = screen.getByRole('complementary', { name: 'Companies' });
    expect(within(panel).getByRole('heading', { name: 'Companies' })).toBeTruthy();
    expect(within(panel).getByRole('textbox', { name: 'Note' })).toBeTruthy();
    expect(panel).toHaveStyle({ width: '360px' });
    const region = slot('shell-aside');
    expect(region).toHaveAttribute('data-mode', 'push');
    const work = container.querySelector('.lq-frame-work');
    // The module bar spans the screen list and the work area, so they share a column.
    expect(region.parentElement).toBe(work?.closest('.lq-frame-column')?.parentElement);
    expect(work?.compareDocumentPosition(region)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    act(() => layout.update({ aside: { mode: 'overlay' } }));
    expect(slot('shell-aside')).toHaveAttribute('data-mode', 'overlay');
    expect(screen.getByRole('complementary', { name: 'Companies' })).toBe(panel);
  });

  it('resizes the side panel from its handle, on the edge facing the work area', () => {
    renderShell();
    fireEvent.click(toggle());
    const handle = screen.getByRole('separator', { name: 'Resize side panel' });
    expect(handle).toHaveAttribute('data-edge', 'start');
    expect(handle).toHaveAttribute('aria-valuemin', '280');
    expect(handle).toHaveAttribute('aria-valuemax', '640');
    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    expect(layout.config.aside.width).toBe(368);

    fireEvent.pointerDown(handle, { clientX: 500, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 480, pointerId: 1 });
    expect(screen.getByRole('complementary', { name: 'Companies' })).toHaveStyle({
      width: '388px',
    });
    expect(layout.config.aside.width).toBe(368);
    fireEvent.pointerUp(handle, { clientX: 480, pointerId: 1 });
    expect(layout.config.aside.width).toBe(388);

    act(() => layout.update({ navSide: 'end' }));
    expect(screen.getByRole('separator', { name: 'Resize side panel' })).toHaveAttribute(
      'data-edge',
      'end',
    );
  });

  it('closes the side panel from its header and returns focus to the toggle', () => {
    renderShell();
    fireEvent.click(toggle());
    const panel = screen.getByRole('complementary', { name: 'Companies' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Close side panel' }));
    expect(layout.config.aside.open).toBe(false);
    expect(screen.queryByRole('complementary', { name: 'Companies' })).toBeNull();
    expect(toggle()).toHaveFocus();
  });

  describe('overlay side panel focus', () => {
    it('moves focus into the overlay panel when the toggle opens it', () => {
      renderShell();
      act(() => layout.update({ aside: { mode: 'overlay' } }));
      fireEvent.click(toggle());
      expect(screen.getByRole('complementary', { name: 'Companies' })).toHaveFocus();
    });

    it('closes the overlay panel on Escape and returns focus to the toggle', () => {
      renderShell();
      act(() => layout.update({ aside: { mode: 'overlay' } }));
      fireEvent.click(toggle());
      const note = within(screen.getByRole('complementary', { name: 'Companies' })).getByRole(
        'textbox',
        { name: 'Note' },
      );
      note.focus();
      fireEvent.keyDown(note, { key: 'Escape' });
      expect(layout.config.aside.open).toBe(false);
      expect(screen.queryByRole('complementary', { name: 'Companies' })).toBeNull();
      expect(toggle()).toHaveFocus();
    });

    it('does not take focus when the page loads with the overlay panel already open', () => {
      render(
        <LayoutProvider
          storage={memory}
          initialLayout={{ ...treeFrame, aside: { mode: 'overlay', open: true } }}
        >
          <Frame>
            <Page />
          </Frame>
        </LayoutProvider>,
      );
      expect(screen.getByRole('complementary', { name: 'Companies' })).not.toHaveFocus();
      expect(document.body).toHaveFocus();
    });

    it('leaves focus and Escape alone in push mode', () => {
      renderShell();
      toggle().focus();
      fireEvent.click(toggle());
      expect(toggle()).toHaveFocus();
      const panel = screen.getByRole('complementary', { name: 'Companies' });
      fireEvent.keyDown(within(panel).getByRole('textbox', { name: 'Note' }), { key: 'Escape' });
      expect(layout.config.aside.open).toBe(true);
    });
  });

  it('shows no toggle and no panel for a page without a side panel', () => {
    const { slot } = renderShell(<Page aside={false} />);
    act(() => layout.update({ aside: { open: true } }));
    expect(screen.queryByRole('button', { name: /side panel/ })).toBeNull();
    expect(screen.queryByRole('complementary', { name: 'Companies' })).toBeNull();
    expect(slot('shell-aside')).toBeEmptyDOMElement();
    expect(screen.getByRole('status', { name: 'Aside state' })).toHaveTextContent('false:false');
  });

  it('keeps one name on the toggle and reports the state with aria-pressed', () => {
    renderShell();
    const button = toggle();
    expect(button).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(button);
    expect(toggle()).toBe(button);
    expect(button).toHaveAccessibleName('Side panel');
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: /^(Show|Hide) side panel$/ })).toBeNull();
  });

  it('does not take focus later when a closed panel is asked to close', () => {
    let slots: ShellSlots | null = null;
    function Probe() {
      slots = useShellSlots();
      return null;
    }
    renderShell(
      <>
        <Page />
        <Probe />
      </>,
    );
    act(() => slots?.closeAside());
    fireEvent.click(toggle());
    const draft = screen.getByRole('textbox', { name: 'Draft' });
    draft.focus();
    act(() => layout.update({ aside: { open: false } }));
    expect(draft).toHaveFocus();
  });

  it('drops a side panel width being dragged when the panel goes away mid-drag', () => {
    renderShell();
    fireEvent.click(toggle());
    const handle = screen.getByRole('separator', { name: 'Resize side panel' });
    fireEvent.pointerDown(handle, { clientX: 500, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 440, pointerId: 1 });
    expect(screen.getByRole('complementary', { name: 'Companies' })).toHaveStyle({
      width: '420px',
    });
    act(() => layout.update({ aside: { open: false } }));
    act(() => layout.update({ aside: { open: true } }));
    expect(layout.config.aside.width).toBe(360);
    expect(screen.getByRole('complementary', { name: 'Companies' })).toHaveStyle({
      width: '360px',
    });
  });

  it('hides the panel once the last of two pages that claimed it unmounts', () => {
    function Two() {
      const [shown, setShown] = useState({ first: true, second: true });
      return (
        <>
          <button type="button" onClick={() => setShown((s) => ({ ...s, first: false }))}>
            drop first
          </button>
          <button type="button" onClick={() => setShown((s) => ({ ...s, second: false }))}>
            drop second
          </button>
          {shown.first ? <Page footer={false} /> : null}
          {shown.second ? <Page footer={false} /> : null}
        </>
      );
    }
    const { slot } = renderShell(<Two />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Side panel' })[0] as HTMLElement);
    expect(screen.getAllByRole('textbox', { name: 'Note' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'drop first' }));
    expect(screen.getByRole('complementary', { name: 'Companies' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'drop second' }));
    expect(screen.queryByRole('complementary', { name: 'Companies' })).toBeNull();
    expect(slot('shell-aside')).toBeEmptyDOMElement();
  });
});

describe('PageFrame in the shell on a narrow screen', () => {
  it('shows the overlay side panel as a bottom sheet that Escape closes, focus back on the toggle', () => {
    viewport?.resize(800);
    const { slot } = renderShell();
    act(() => layout.update({ aside: { mode: 'overlay' } }));
    expect(layout.config.aside.mode).toBe('overlay');
    const show = toggle();
    show.focus();
    fireEvent.click(show);

    const sheet = screen.getByRole('dialog', { name: 'Companies' });
    expect(within(sheet).getByRole('textbox', { name: 'Note' })).toBeTruthy();
    expect(sheet.closest('.ant-drawer-bottom')).not.toBeNull();
    expect(slot('shell-aside')).toBeEmptyDOMElement();
    expect(screen.queryByRole('complementary', { name: 'Companies' })).toBeNull();
    const note = typeDraft('Note');
    // The sheet renders outside the page root, so it brings the kit variables and focus ring.
    const root = note.closest<HTMLElement>('.lq-root');
    expect(root?.style.getPropertyValue('--lq-text') ?? '').not.toBe('');
    expect(root?.style.getPropertyValue('--lq-color-focus-ring') ?? '').not.toBe('');
    note.focus();
    expect(note).toHaveFocus();

    fireEvent.keyDown(note, { key: 'Escape' });
    expect(layout.config.aside.open).toBe(false);
    expect(toggle()).toHaveAttribute('aria-pressed', 'false');
    expect(toggle()).toHaveFocus();
  });

  it('moves an open panel between the sheet and the region as the screen changes', () => {
    renderShell();
    fireEvent.click(toggle());
    const note = typeDraft('Note');
    act(() => viewport?.resize(800));
    expect(within(screen.getByRole('dialog', { name: 'Companies' })).getByRole('textbox')).toBe(
      note,
    );
    act(() => viewport?.resize(1400));
    expect(
      within(screen.getByRole('complementary', { name: 'Companies' })).getByRole('textbox'),
    ).toBe(note);
    expect(note).toHaveValue('unsaved');
  });
});
