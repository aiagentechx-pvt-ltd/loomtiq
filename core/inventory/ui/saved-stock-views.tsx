import { useState } from 'react';
import { preferenceLimits, stockStatuses, type SavedStockView } from '@loomtiq/contracts';
import { Button, FormDialog, InlineAlert, Select, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { StockFilterValues } from './stock-filters';

export type { SavedStockView };

/** The host's saved views, and the write that stores one more. Without this the menu is not drawn. */
export interface SavedStockViewsSetup {
  views: readonly SavedStockView[];
  save: (view: SavedStockView) => Promise<void>;
}

function statusOf(value: string | undefined): StockFilterValues['status'] {
  if (value === undefined) {
    return '';
  }
  return stockStatuses.find((status) => status === value) ?? '';
}

/** The view to store for the filters on screen. A plain filtered list stores no grouping. */
export function viewFromFilters(name: string, filters: StockFilterValues): SavedStockView {
  const search = filters.search.trim();
  return {
    name: name.trim(),
    grouping: filters.groupBy === 'none' ? null : filters.groupBy,
    filters: {
      ...(search === '' ? {} : { search }),
      ...(filters.locationId === '' ? {} : { locationId: filters.locationId }),
      ...(filters.status === '' ? {} : { status: filters.status }),
      ...(filters.stateKey === '' ? {} : { stateKey: filters.stateKey }),
    },
  };
}

/** The filters a saved view puts back on the page. */
export function filtersFromView(view: SavedStockView): StockFilterValues {
  return {
    search: view.filters.search ?? '',
    locationId: view.filters.locationId ?? '',
    status: statusOf(view.filters.status),
    stateKey: view.filters.stateKey ?? '',
    groupBy: view.grouping ?? 'none',
  };
}

function SavedViewsMenu({
  views,
  onChoose,
}: {
  views: readonly SavedStockView[];
  onChoose: (view: SavedStockView) => void;
}) {
  const t = useMessages();
  return (
    <Select
      aria-label={t('inventory.stock.view.menu')}
      placeholder={t('inventory.stock.view.menu')}
      width="compact"
      options={views.map((view) => ({ value: view.name, label: view.name }))}
      onChange={(name) => {
        const chosen = views.find((view) => view.name === name);
        if (chosen !== undefined) {
          onChoose(chosen);
        }
      }}
    />
  );
}

function SaveViewDialog({
  filters,
  save,
  onClose,
  onFailed,
}: {
  filters: StockFilterValues;
  save: (view: SavedStockView) => Promise<void>;
  onClose: () => void;
  onFailed: () => void;
}) {
  const t = useMessages();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const trimmed = name.trim();

  const confirm = async () => {
    setBusy(true);
    try {
      await save(viewFromFilters(trimmed, filters));
      onClose();
    } catch {
      onFailed();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialog
      open
      title={t('inventory.stock.saveView')}
      confirmLabel={t('inventory.stock.saveView')}
      confirmDisabled={trimmed === '' || trimmed.length > preferenceLimits.savedViewName}
      busy={busy}
      onConfirm={() => void confirm()}
      onCancel={onClose}
    >
      <TextField
        labelKey="inventory.stock.view.name"
        name="savedViewName"
        value={name}
        onChange={setName}
      />
    </FormDialog>
  );
}

/** The views menu and Save view. Drawn only when the host gives views. */
export function SavedStockViews({
  savedViews,
  filters,
  onApply,
}: {
  savedViews: SavedStockViewsSetup;
  filters: StockFilterValues;
  onApply: (filters: StockFilterValues) => void;
}) {
  const t = useMessages();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  return (
    <>
      <SavedViewsMenu
        views={savedViews.views}
        onChoose={(view) => {
          setFailed(false);
          onApply(filtersFromView(view));
        }}
      />
      <Button
        onClick={() => {
          setFailed(false);
          setDialogOpen(true);
        }}
      >
        {t('inventory.stock.saveView')}
      </Button>
      {dialogOpen ? (
        <SaveViewDialog
          filters={filters}
          save={savedViews.save}
          onClose={() => setDialogOpen(false)}
          onFailed={() => setFailed(true)}
        />
      ) : null}
      {failed ? <InlineAlert tone="error" title={t('inventory.stock.view.failed')} /> : null}
    </>
  );
}
