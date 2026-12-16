import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { translate as t } from '../i18n/translate';
import { UiKitProvider } from '../provider/ui-provider';
import { Button, Select } from './controls';
import { BulkActionBar, ReportFilterField, ReportFilters } from './list-chrome';

afterEach(cleanup);

const wrap = (node: React.ReactNode) =>
  render(<UiKitProvider colorScheme="light">{node}</UiKitProvider>);

describe('ReportFilters', () => {
  it('#553 TC1 takes labelled fields and actions, and Export is a default button', () => {
    const onExport = vi.fn();
    const onRun = vi.fn();
    wrap(
      <ReportFilters
        actions={[
          {
            key: 'export',
            label: t('reportFilters.story.export'),
            export: true,
            onClick: onExport,
          },
          { key: 'run', label: t('reportFilters.story.run'), primary: true, onClick: onRun },
        ]}
      >
        <ReportFilterField labelKey="reportFilters.story.period">
          <Select
            aria-label="Date range"
            variant="filled"
            value="90"
            options={[{ value: '90', label: 'Last 90 days' }]}
            onChange={() => {}}
          />
        </ReportFilterField>
        <ReportFilterField labelKey="reportFilters.story.buyer">
          <Select
            aria-label={t('reportFilters.story.buyer')}
            variant="filled"
            value="all"
            options={[{ value: 'all', label: 'All buyers' }]}
            onChange={() => {}}
          />
        </ReportFilterField>
      </ReportFilters>,
    );

    expect(screen.getByRole('combobox', { name: t('reportFilters.story.period') })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: t('reportFilters.story.buyer') })).toBeTruthy();
    const exportButton = screen.getByRole('button', { name: t('reportFilters.story.export') });
    const runButton = screen.getByRole('button', { name: t('reportFilters.story.run') });
    expect(exportButton.className).not.toMatch(/ant-btn-primary/);
    expect(runButton.className).toMatch(/ant-btn-primary/);
    fireEvent.click(exportButton);
    expect(onExport).toHaveBeenCalledOnce();
  });

  it('draws fields from both the fields prop and children', () => {
    wrap(
      <ReportFilters
        actions={[{ key: 'run', label: t('reportFilters.story.run'), onClick: () => {} }]}
        fields={
          <ReportFilterField labelKey="reportFilters.story.period">
            <Select
              aria-label={t('reportFilters.story.period')}
              variant="filled"
              value="90"
              options={[{ value: '90', label: 'Last 90 days' }]}
              onChange={() => {}}
            />
          </ReportFilterField>
        }
      >
        <ReportFilterField labelKey="reportFilters.story.buyer">
          <Select
            aria-label={t('reportFilters.story.buyer')}
            variant="filled"
            value="all"
            options={[{ value: 'all', label: 'All buyers' }]}
            onChange={() => {}}
          />
        </ReportFilterField>
      </ReportFilters>,
    );
    expect(screen.getByRole('combobox', { name: t('reportFilters.story.period') })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: t('reportFilters.story.buyer') })).toBeTruthy();
  });
});

describe('BulkActionBar', () => {
  it('draws nothing when no row is selected', () => {
    wrap(<BulkActionBar count={0} onClear={() => {}} />);
    expect(screen.queryByText(/selected/)).toBeNull();
  });

  it('keeps Deactivate, Export selected and Clear for a list selection', () => {
    const onDeactivate = vi.fn();
    const onExport = vi.fn();
    const onClear = vi.fn();
    wrap(
      <BulkActionBar count={2} onDeactivate={onDeactivate} onExport={onExport} onClear={onClear} />,
    );
    expect(screen.getByText('2 selected')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export selected' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onDeactivate).toHaveBeenCalledOnce();
    expect(onExport).toHaveBeenCalledOnce();
    expect(onClear).toHaveBeenCalledOnce();
  });

  it('#553 TC2 takes caller actions with the selected count in their names', () => {
    const onRetry = vi.fn();
    wrap(
      <BulkActionBar
        count={4}
        showDeactivate={false}
        showExport={false}
        onClear={() => {}}
        actions={[
          { key: 'assign', label: 'Assign', onClick: () => {} },
          { key: 'retry', label: 'Retry selected (4)', primary: true, onClick: onRetry },
        ]}
      />,
    );
    const assign = screen.getByRole('button', { name: 'Assign' });
    expect(assign.className).not.toMatch(/ant-btn-primary/);
    const retry = screen.getByRole('button', { name: 'Retry selected (4)' });
    expect(retry.className).toMatch(/ant-btn-primary/);
    fireEvent.click(retry);
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('draws a leading slot before the action buttons', () => {
    wrap(
      <BulkActionBar
        count={1}
        showDeactivate={false}
        showExport={false}
        onClear={() => {}}
        leading={
          <>
            <span>{t('reportFilters.story.applyToSelected')}</span>
            <Select
              aria-label={t('reportFilters.story.disposition')}
              variant="filled"
              value="claim"
              options={[{ value: 'claim', label: 'Claim from supplier' }]}
              onChange={() => {}}
            />
            <Button onClick={() => {}}>{t('reportFilters.story.apply')}</Button>
          </>
        }
      />,
    );
    expect(screen.getByText(t('reportFilters.story.applyToSelected'))).toBeTruthy();
    expect(screen.getByRole('button', { name: t('reportFilters.story.apply') })).toBeTruthy();
  });
});
