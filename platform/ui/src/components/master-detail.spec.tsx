import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createRef, useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import {
  MasterDetail,
  MasterDetailList,
  MasterDetailPanel,
  type MasterDetailHandle,
} from './master-detail';
import { PageHeader } from '../shell/page';

afterEach(cleanup);

const focusCss = readFileSync(join(__dirname, '../theme/focus.css'), 'utf8');

function wrap(node: ReactNode) {
  return render(<UiKitProvider>{node}</UiKitProvider>);
}

function sampleLayout(detailRef?: React.RefObject<MasterDetailHandle | null>) {
  return (
    <MasterDetail ref={detailRef}>
      <MasterDetailList>
        <table className="lq-plan-table">
          <caption>Lots and packages</caption>
          <tbody>
            <tr>
              <th scope="row">
                <button type="button" onClick={() => detailRef?.current?.focusPanelHeading()}>
                  R-0051
                </button>
              </th>
              <td>92.4 m</td>
            </tr>
          </tbody>
        </table>
      </MasterDetailList>
      <MasterDetailPanel headingId="package-heading" onClose={() => undefined}>
        <div className="lq-heading-row">
          <h2 id="package-heading">Package PK-0051</h2>
        </div>
        <p>Allocated to CO-8812</p>
      </MasterDetailPanel>
    </MasterDetail>
  );
}

describe('MasterDetail', () => {
  it('#550 TC1 lays the list beside the panel in one card and stacks under 760px', () => {
    expect(focusCss).toMatch(
      /@media \(max-width: 760px\)[\s\S]*?\.lq-master-detail\s*\{[^}]*flex-direction:\s*column/,
    );
    const { container } = wrap(sampleLayout());
    const card = container.querySelector('.lq-master-detail');
    expect(card).not.toBeNull();
    expect(card?.children).toHaveLength(2);
    expect(card?.querySelector('.lq-master-detail-list')).not.toBeNull();
    expect(card?.querySelector('.lq-master-detail-panel')).not.toBeNull();
    expect(focusCss).toMatch(/\.lq-master-detail\s*\{[^}]*display:\s*flex/);
  });

  it('#550 TC2 moves focus to the panel heading when the panel mounts on select', () => {
    function SelectOpensPanel() {
      const detailRef = createRef<MasterDetailHandle>();
      const [panelOpen, setPanelOpen] = useState(false);
      function selectRow() {
        setPanelOpen(true);
        detailRef.current?.focusPanelHeading();
      }
      return (
        <MasterDetail ref={detailRef}>
          <MasterDetailList>
            <button type="button" onClick={selectRow}>
              Select R-0051
            </button>
          </MasterDetailList>
          {panelOpen ? (
            <MasterDetailPanel headingId="package-heading">
              <h2 id="package-heading">Package PK-0051</h2>
            </MasterDetailPanel>
          ) : null}
        </MasterDetail>
      );
    }
    wrap(<SelectOpensPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Select R-0051' }));
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { level: 2, name: 'Package PK-0051' }),
    );
  });

  it('#550 TC2 moves focus to the panel heading and Escape returns focus to the row', () => {
    const detailRef = createRef<MasterDetailHandle>();
    const onClose = vi.fn(() => {
      screen.getByRole('button', { name: 'Select R-0051' }).focus();
    });
    wrap(
      <MasterDetail ref={detailRef}>
        <MasterDetailList>
          <button type="button" onClick={() => detailRef.current?.focusPanelHeading()}>
            Select R-0051
          </button>
        </MasterDetailList>
        <MasterDetailPanel headingId="package-heading" onClose={onClose}>
          <h2 id="package-heading">Package PK-0051</h2>
        </MasterDetailPanel>
      </MasterDetail>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Select R-0051' }));
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { level: 2, name: 'Package PK-0051' }),
    );
    fireEvent.keyDown(screen.getByRole('region', { name: 'Package PK-0051' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Select R-0051' }));
  });

  it('#550 TC3 keeps the page header outside the master-detail card', () => {
    const { container } = wrap(
      <>
        <PageHeader titleKey="nav.inventory.stock" />
        {sampleLayout()}
      </>,
    );
    const card = container.querySelector('.lq-master-detail');
    const heading = screen.getByRole('heading', { level: 1, name: 'Stock explorer' });
    expect(card).not.toBeNull();
    expect(card?.contains(heading)).toBe(false);
  });

  it('names the panel for a screen reader from its heading', () => {
    wrap(sampleLayout());
    const panel = screen.getByRole('region', { name: 'Package PK-0051' });
    expect(within(panel).getByText('Allocated to CO-8812')).toBeTruthy();
  });

  it("keeps a screen's own class on the card", () => {
    wrap(
      <MasterDetail className="lq-demo-hook">
        <MasterDetailList>list</MasterDetailList>
        <MasterDetailPanel headingId="h">
          <h2 id="h">Record</h2>
        </MasterDetailPanel>
      </MasterDetail>,
    );
    const panel = screen.getByRole('region', { name: 'Record' });
    expect(panel.parentElement?.classList.contains('lq-master-detail')).toBe(true);
    expect(panel.parentElement?.classList.contains('lq-demo-hook')).toBe(true);
  });

  it('can hide the card but keep it mounted', () => {
    wrap(
      <MasterDetail hidden>
        <MasterDetailList>
          <input aria-label="Find a package" />
        </MasterDetailList>
        <MasterDetailPanel headingId="h">
          <h2 id="h">Record</h2>
        </MasterDetailPanel>
      </MasterDetail>,
    );
    const panel = screen.getByRole('region', { name: 'Record', hidden: true });
    const card = panel.parentElement;
    expect(card?.hidden).toBe(true);
    expect(card && within(card).getByLabelText('Find a package')).toBeTruthy();
  });
});
